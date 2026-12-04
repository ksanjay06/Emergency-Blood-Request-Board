require('dotenv').config();

const path = require('path');
const http = require('http');
const express = require('express');
const helmet = require('helmet');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const db = require('./db');
const { getJwtSecret } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const donorRoutes = require('./routes/donor');
const { router: requestRoutes } = require('./routes/requests');
const notificationRoutes = require('./routes/notifications');
const adminRoutes = require('./routes/admin');
const { startJobs } = require('./utils/jobs');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server);
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// Verify JWT during Socket.IO handshake and bind each connection to user_<id>
io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  if (!token || typeof token !== 'string') {
    return next(new Error('Authentication required'));
  }

  try {
    const payload = jwt.verify(token, getJwtSecret());
    const user = db
      .prepare('SELECT id, name, role, is_blocked FROM users WHERE id = ?')
      .get(payload.userId);

    if (!user || user.is_blocked) {
      return next(new Error('Unauthorized or blocked account'));
    }

    socket.user = user;
    return next();
  } catch (err) {
    return next(new Error('Invalid or expired session token'));
  }
});

io.on('connection', (socket) => {
  socket.join(`user_${socket.user.id}`);
});

app.set('io', io);

/**
 * Persists a notification in SQLite and pushes it immediately to the
 * target user's Socket.IO room (`user_<id>`).
 */
function notifyUser(userId, type, message, link = null) {
  const result = db
    .prepare(
      `INSERT INTO notifications (user_id, type, message, link, is_read)
       VALUES (?, ?, ?, ?, 0)`
    )
    .run(userId, type || 'info', message, link);

  const notification = db
    .prepare(
      `SELECT id, user_id, type, message, link, is_read, created_at
       FROM notifications
       WHERE id = ?`
    )
    .get(result.lastInsertRowid);

  if (notification) {
    const safeNotif = { ...notification, is_read: Boolean(notification.is_read) };
    io.to(`user_${userId}`).emit('notification', { notification: safeNotif });
    return safeNotif;
  }
  return null;
}

app.set('notifyUser', notifyUser);

// Security headers with CSP configured to permit Google Fonts and Chart.js CDN
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    }
  })
);

app.use(express.json({ limit: '1mb' }));

// Public live statistics for landing and login counters
app.get('/api/public/stats', (req, res) => {
  const donorsRow = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM donors d
       JOIN users u ON u.id = d.user_id
       WHERE u.is_blocked = 0`
    )
    .get();

  const fulfilledRow = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM requests
       WHERE status = 'fulfilled'`
    )
    .get();

  const citiesRow = db
    .prepare(
      `SELECT COUNT(DISTINCT LOWER(TRIM(city))) AS count
       FROM (
         SELECT city FROM donors
         UNION
         SELECT city FROM requests
       )
       WHERE TRIM(city) != ''`
    )
    .get();

  res.json({
    success: true,
    data: {
      registered_donors: donorsRow ? donorsRow.count : 0,
      requests_fulfilled: fulfilledRow ? fulfilledRow.count : 0,
      cities_covered: citiesRow ? citiesRow.count : 0
    },
    error: null
  });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/donor', donorRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);

// API 404 handler
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    data: null,
    error: 'API endpoint not found'
  });
});

// Clean page routes
const pageRoutes = {
  '/': 'index.html',
  '/login': 'login.html',
  '/register': 'register.html',
  '/board': 'board.html',
  '/profile': 'profile.html',
  '/my-requests': 'my-requests.html',
  '/admin': 'admin.html'
};

Object.entries(pageRoutes).forEach(([routePath, fileName]) => {
  app.get(routePath, (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, fileName));
  });
});

// Static frontend assets
app.use(express.static(PUBLIC_DIR));

// Page 404 handler
app.use((req, res) => {
  res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'));
});

// Global error handler
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'Invalid JSON payload'
    });
  }

  console.error('[Server Error]', err);
  if (req.path.startsWith('/api')) {
    return res.status(err.status || 500).json({
      success: false,
      data: null,
      error: err.status && err.status < 500 ? err.message : 'Something went wrong on the server'
    });
  }

  return res.status(500).send('Internal Server Error');
});

if (require.main === module) {
  startJobs(io);
  server.listen(PORT, () => {
    console.log(`LifeLine server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, server, io };
