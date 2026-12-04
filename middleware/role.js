/**
 * Restricts route access to one or more allowed user roles.
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        data: null,
        error: 'Authentication required'
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        data: null,
        error: 'You do not have permission to access this resource'
      });
    }

    return next();
  };
}

module.exports = { requireRole };
