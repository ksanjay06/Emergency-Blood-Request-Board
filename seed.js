require('dotenv').config();

/**
 * Seed accounts are for testing only; real users register themselves.
 * Safe to re-run: clears existing demo/app rows and recreates fresh seed data.
 */

const bcrypt = require('bcrypt');
const db = require('./db');

const BCRYPT_ROUNDS = 10;
const ADMIN_PASS = 'Admin@123';
const DEMO_PASS = 'Demo@1234';

function daysAgoIso(days) {
  const dt = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return dt.toISOString().slice(0, 10);
}

function hoursFromNowIso(hours) {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

async function seed() {
  console.log('Seeding LifeLine database (seed accounts are for testing only; real users register themselves)...');

  const adminHash = await bcrypt.hash(ADMIN_PASS, BCRYPT_ROUNDS);
  const demoHash = await bcrypt.hash(DEMO_PASS, BCRYPT_ROUNDS);

  const runSeedTx = db.transaction(() => {
    // Clear in dependency-safe order and reset autoincrement sequences
    db.exec(`
      DELETE FROM audit_log;
      DELETE FROM notifications;
      DELETE FROM responses;
      DELETE FROM requests;
      DELETE FROM donors;
      DELETE FROM users;
      DELETE FROM sqlite_sequence WHERE name IN ('users', 'requests', 'responses', 'notifications', 'audit_log');
    `);

    const insertUser = db.prepare(
      `INSERT INTO users (name, email, phone, password_hash, role, is_blocked)
       VALUES (?, ?, ?, ?, ?, 0)`
    );

    const insertDonor = db.prepare(
      `INSERT INTO donors (user_id, blood_group, city, area, dob, weight_kg, last_donated, is_available, total_donations)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // 1. Admin
    const adminId = insertUser.run(
      'LifeLine Admin',
      'admin@demo.com',
      '+91 98400 00001',
      adminHash,
      'admin'
    ).lastInsertRowid;

    // 2. 6 Chennai donors (mix of groups, areas, availability, and 1 recent donation cooldown)
    const donorsSpec = [
      {
        name: 'Karthik Subramanian',
        email: 'karthik.donor@demo.com',
        phone: '+91 98401 11001',
        blood_group: 'O+',
        city: 'Chennai',
        area: 'Adyar',
        dob: '1994-03-15',
        weight_kg: 70,
        last_donated: null,
        is_available: 1,
        total_donations: 2
      },
      {
        name: 'Divya Lakshmi',
        email: 'divya.donor@demo.com',
        phone: '+91 98402 22002',
        blood_group: 'A+',
        city: 'Chennai',
        area: 'T. Nagar',
        dob: '1997-07-22',
        weight_kg: 56,
        last_donated: daysAgoIso(180),
        is_available: 1,
        total_donations: 3
      },
      {
        name: 'Praveen Kumar',
        email: 'praveen.donor@demo.com',
        phone: '+91 98403 33003',
        blood_group: 'B+',
        city: 'Chennai',
        area: 'Velachery',
        dob: '1992-11-08',
        weight_kg: 74,
        // Recently donated 15 days ago -> ineligible for 75 more days
        last_donated: daysAgoIso(15),
        is_available: 1,
        total_donations: 5
      },
      {
        name: 'Nandhini Raj',
        email: 'nandhini.donor@demo.com',
        phone: '+91 98404 44004',
        blood_group: 'O-',
        city: 'Chennai',
        area: 'Anna Nagar',
        dob: '1996-01-19',
        weight_kg: 54,
        last_donated: daysAgoIso(120),
        is_available: 1,
        total_donations: 1
      },
      {
        name: 'Suresh Babu',
        email: 'suresh.donor@demo.com',
        phone: '+91 98405 55005',
        blood_group: 'AB+',
        city: 'Chennai',
        area: 'Tambaram',
        dob: '1989-09-12',
        weight_kg: 78,
        last_donated: null,
        // Availability toggled OFF
        is_available: 0,
        total_donations: 0
      },
      {
        name: 'Ananya Krishnan',
        email: 'ananya.donor@demo.com',
        phone: '+91 98406 66006',
        blood_group: 'B-',
        city: 'Chennai',
        area: 'Guindy',
        dob: '1998-05-04',
        weight_kg: 52,
        last_donated: null,
        is_available: 1,
        total_donations: 1
      }
    ];

    const donorIds = {};
    for (const d of donorsSpec) {
      const uid = insertUser.run(d.name, d.email, d.phone, demoHash, 'donor').lastInsertRowid;
      insertDonor.run(
        uid,
        d.blood_group,
        d.city,
        d.area,
        d.dob,
        d.weight_kg,
        d.last_donated,
        d.is_available,
        d.total_donations
      );
      donorIds[d.email] = uid;
    }

    // 3. 2 Demo Requesters
    const req1Id = insertUser.run(
      'Rajeshwari Venkat',
      'rajeshwari.req@demo.com',
      '+91 98407 77001',
      demoHash,
      'requester'
    ).lastInsertRowid;

    const req2Id = insertUser.run(
      'Mohammed Irfan',
      'irfan.req@demo.com',
      '+91 98408 88002',
      demoHash,
      'requester'
    ).lastInsertRowid;

    // 4. 4 Sample Requests with realistic Chennai hospitals
    const insertReq = db.prepare(
      `INSERT INTO requests (
         requester_id, patient_name, blood_group, component, units_needed,
         hospital, city, area, urgency, needed_by, reason, contact_phone, status
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const apolloReqId = insertReq.run(
      req1Id,
      'Meenakshi Sundaram',
      'A+',
      'whole_blood',
      2,
      'Apollo Hospitals, Greams Road',
      'Chennai',
      'Greams Road',
      'critical',
      hoursFromNowIso(6),
      'Emergency cardiac bypass surgery scheduled tonight',
      '+91 98407 77001',
      'open'
    ).lastInsertRowid;

    const miotReqId = insertReq.run(
      req2Id,
      'Arvind Swaminathan',
      'B+',
      'platelets',
      2,
      'MIOT International',
      'Chennai',
      'Manapakkam',
      'within_24h',
      hoursFromNowIso(18),
      'Dengue platelet drop — ICU Ward 3',
      '+91 98408 88002',
      'open'
    ).lastInsertRowid;

    insertReq.run(
      req1Id,
      'Lakshmi Narayanan',
      'AB+',
      'plasma',
      1,
      'Government General Hospital',
      'Chennai',
      'Park Town',
      'planned',
      hoursFromNowIso(48),
      'Scheduled hepatic procedure preparation',
      '+91 98407 77001',
      'open'
    );

    const fortisReqId = insertReq.run(
      req2Id,
      'Senthil Nathan',
      'O+',
      'whole_blood',
      2,
      'Fortis Malar',
      'Chennai',
      'Adyar',
      'within_24h',
      hoursFromNowIso(12),
      'Orthopedic trauma stabilization',
      '+91 98408 88002',
      'fulfilled'
    ).lastInsertRowid;

    // Sample responses so requester dashboard & donor history look realistic
    db.prepare(
      `INSERT INTO responses (request_id, donor_id, status) VALUES (?, ?, 'accepted')`
    ).run(apolloReqId, donorIds['karthik.donor@demo.com']);

    db.prepare(
      `INSERT INTO responses (request_id, donor_id, status) VALUES (?, ?, 'donated')`
    ).run(fortisReqId, donorIds['divya.donor@demo.com']);

    // Sample notifications
    const insertNotif = db.prepare(
      `INSERT INTO notifications (user_id, type, message, link, is_read) VALUES (?, ?, ?, ?, ?)`
    );
    insertNotif.run(
      donorIds['divya.donor@demo.com'],
      'new_request',
      'Urgent A+ request at Apollo Hospitals, Greams Road, Chennai',
      '/board',
      0
    );
    insertNotif.run(
      donorIds['nandhini.donor@demo.com'],
      'new_request',
      'Urgent A+ request at Apollo Hospitals, Greams Road, Chennai',
      '/board',
      0
    );
    insertNotif.run(
      req1Id,
      'donor_responded',
      'Karthik Subramanian (O+) pledged to donate for Meenakshi Sundaram',
      '/my-requests',
      0
    );

    // Initial audit entry
    db.prepare(
      `INSERT INTO audit_log (admin_id, action, target_type, target_id) VALUES (?, ?, ?, ?)`
    ).run(adminId, 'seed_initialized', 'system', null);

    return { donorsSpec, apolloReqId, miotReqId };
  });

  runSeedTx();

  console.log('\n=== LifeLine Demo Accounts (for testing only) ===');
  console.log('Admin:     admin@demo.com / Admin@123');
  console.log('Requester: rajeshwari.req@demo.com / Demo@1234');
  console.log('Requester: irfan.req@demo.com / Demo@1234');
  console.log('Donor (O+, Adyar, eligible):                 karthik.donor@demo.com / Demo@1234');
  console.log('Donor (A+, T. Nagar, eligible, 3 donations): divya.donor@demo.com / Demo@1234');
  console.log('Donor (B+, Velachery, INELIGIBLE 90d gap):   praveen.donor@demo.com / Demo@1234');
  console.log('Donor (O-, Anna Nagar, universal eligible):  nandhini.donor@demo.com / Demo@1234');
  console.log('Donor (AB+, Tambaram, availability OFF):     suresh.donor@demo.com / Demo@1234');
  console.log('Donor (B-, Guindy, eligible):                ananya.donor@demo.com / Demo@1234');
  console.log('===============================================\n');
}

seed()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
