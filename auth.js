// Secure Authentication Module for Sai Krupa Dental Care Admin Panel
const bcrypt = require('bcrypt');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const { body, validationResult } = require('express-validator');
const crypto = require('crypto');
const csrf = require('csrf');

// Configuration constants
const SALT_ROUNDS = 12;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(64).toString('hex');
const SESSION_TIMEOUT = 30 * 60 * 1000; // 30 minutes
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_TIME = 15 * 60 * 1000; // 15 minutes

// In-memory storage for admin credentials and failed attempts
// In production, use a proper database
let adminCredentials = {
    username: 'admin',
    // Default password: 'Password@1' - should be changed on first login
    passwordHash: '$2b$12$YFsOLJOBkBWaFAam2IhqMOrBblP4LWXPh5xtuyM/7QwF1A3T7kglq',
    email: 'admin@saikrupadental.in',
    lastLogin: null,
    mustChangePassword: true
};

let failedAttempts = new Map(); // Track failed login attempts by IP
let passwordResetTokens = new Map(); // Store password reset tokens

// CSRF protection setup
const csrfTokens = csrf();
const csrfSecret = crypto.randomBytes(32).toString('hex');

// Security middleware configuration
const securityMiddleware = helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://cdnjs.cloudflare.com"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "https:"],
            connectSrc: ["'self'"],
            fontSrc: ["'self'", "https://cdnjs.cloudflare.com"],
            objectSrc: ["'none'"],
            mediaSrc: ["'self'"],
            frameSrc: ["'none'"],
        },
    },
    crossOriginEmbedderPolicy: false
});

// Rate limiting for login attempts
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: MAX_LOGIN_ATTEMPTS,
    message: {
        error: 'Too many login attempts, please try again later.',
        retryAfter: 15 * 60 // seconds
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
        res.status(429).json({
            error: 'Too many login attempts, please try again later.',
            retryAfter: 15 * 60
        });
    }
});

// Session configuration with enhanced security
const sessionConfig = {
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: true, // Reset expiration on activity
    cookie: {
        secure: process.env.NODE_ENV === 'production', // HTTPS only in production
        httpOnly: true, // Prevent XSS
        maxAge: SESSION_TIMEOUT,
        sameSite: 'strict' // CSRF protection
    },
    name: 'sessionId', // Don't use default session name
    genid: () => crypto.randomBytes(32).toString('hex')
};

// Password validation rules
const passwordValidation = [
    body('password')
        .isLength({ min: 8 })
        .withMessage('Password must be at least 8 characters long')
        .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
        .withMessage('Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character')
];

// Username validation
const usernameValidation = [
    body('username')
        .isLength({ min: 3, max: 50 })
        .withMessage('Username must be between 3 and 50 characters')
        .matches(/^[a-zA-Z0-9_]+$/)
        .withMessage('Username can only contain letters, numbers, and underscores')
];

// Content validation for admin endpoints
const contentValidation = [
    body('heading')
        .optional()
        .isLength({ min: 1, max: 200 })
        .withMessage('Heading must be between 1 and 200 characters')
        .trim(),
    body('description')
        .optional()
        .isLength({ max: 2000 })
        .withMessage('Description must not exceed 2000 characters')
        .trim(),
    body('items')
        .optional()
        .isArray()
        .withMessage('Items must be an array'),
    body('items.*.question')
        .optional()
        .isLength({ min: 1, max: 500 })
        .withMessage('Question must be between 1 and 500 characters')
        .trim(),
    body('items.*.answer')
        .optional()
        .isLength({ min: 1, max: 2000 })
        .withMessage('Answer must be between 1 and 2000 characters')
        .trim(),
    body('items.*.title')
        .optional()
        .isLength({ min: 1, max: 200 })
        .withMessage('Title must be between 1 and 200 characters')
        .trim(),
    body('items.*.content')
        .optional()
        .isLength({ min: 1, max: 1000 })
        .withMessage('Content must be between 1 and 1000 characters')
        .trim()
];

// Appointment validation
const appointmentValidation = [
    body('status')
        .optional()
        .isIn(['pending', 'active', 'review', 'completed', 'rejected'])
        .withMessage('Invalid appointment status'),
    body('adminNotes')
        .optional()
        .isLength({ max: 1000 })
        .withMessage('Admin notes must not exceed 1000 characters')
        .trim()
];

// Contact info validation
const contactInfoValidation = [
    body('heading')
        .optional()
        .isLength({ min: 1, max: 200 })
        .withMessage('Heading must be between 1 and 200 characters')
        .trim(),
    body('items')
        .optional()
        .isArray({ max: 10 })
        .withMessage('Contact items must be an array with maximum 10 items'),
    body('items.*.title')
        .optional()
        .isLength({ min: 1, max: 100 })
        .withMessage('Contact item title must be between 1 and 100 characters')
        .trim(),
    body('items.*.content')
        .optional()
        .isLength({ min: 1, max: 500 })
        .withMessage('Contact item content must be between 1 and 500 characters')
        .trim()
];

// Validation error handler
function handleValidationErrors(req, res, next) {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            message: 'Validation failed',
            errors: errors.array()
        });
    }
    next();
}

// Email validation
const emailValidation = [
    body('email')
        .isEmail()
        .withMessage('Please provide a valid email address')
        .normalizeEmail()
];

// Hash password function
async function hashPassword(password) {
    try {
        return await bcrypt.hash(password, SALT_ROUNDS);
    } catch (error) {
        throw new Error('Error hashing password');
    }
}

// Verify password function
async function verifyPassword(password, hash) {
    try {
        return await bcrypt.compare(password, hash);
    } catch (error) {
        throw new Error('Error verifying password');
    }
}

// Check if IP is locked out
function isLockedOut(ip) {
    const attempts = failedAttempts.get(ip);
    if (!attempts) return false;
    
    if (attempts.count >= MAX_LOGIN_ATTEMPTS) {
        const timeSinceLastAttempt = Date.now() - attempts.lastAttempt;
        if (timeSinceLastAttempt < LOCKOUT_TIME) {
            return true;
        } else {
            // Reset attempts after lockout period
            failedAttempts.delete(ip);
            return false;
        }
    }
    return false;
}

// Record failed login attempt
function recordFailedAttempt(ip) {
    const attempts = failedAttempts.get(ip) || { count: 0, lastAttempt: 0 };
    attempts.count++;
    attempts.lastAttempt = Date.now();
    failedAttempts.set(ip, attempts);
}

// Clear failed attempts on successful login
function clearFailedAttempts(ip) {
    failedAttempts.delete(ip);
}

// Authentication middleware
function requireAuth(req, res, next) {
    if (req.session && req.session.isAuthenticated) {
        // Check session timeout
        const now = Date.now();
        const sessionAge = now - req.session.loginTime;
        
        if (sessionAge > SESSION_TIMEOUT) {
            req.session.destroy((err) => {
                if (err) console.error('Session destruction error:', err);
            });
            
            // Check if this is a browser request (HTML) or API request (JSON)
            if (req.accepts('html') && !req.xhr && !req.path.startsWith('/api/')) {
                return res.redirect('/login');
            }
            return res.status(401).json({ error: 'Session expired', requiresLogin: true });
        }
        
        // Update last activity
        req.session.lastActivity = now;
        return next();
    }
    
    // Check if this is a browser request (HTML) or API request (JSON)
    if (req.accepts('html') && !req.xhr && !req.path.startsWith('/api/')) {
        return res.redirect('/login');
    }
    
    res.status(401).json({ error: 'Authentication required', requiresLogin: true });
}

// Generate password reset token
function generateResetToken() {
    return crypto.randomBytes(32).toString('hex');
}

// Validate reset token
function validateResetToken(token) {
    const tokenData = passwordResetTokens.get(token);
    if (!tokenData) return false;
    
    const now = Date.now();
    const tokenAge = now - tokenData.createdAt;
    const TOKEN_EXPIRY = 60 * 60 * 1000; // 1 hour
    
    if (tokenAge > TOKEN_EXPIRY) {
        passwordResetTokens.delete(token);
        return false;
    }
    
    return true;
}

// Input sanitization middleware
function sanitizeInput(req, res, next) {
    // Sanitize common XSS vectors
    const sanitizeString = (str) => {
        if (typeof str !== 'string') return str;
        return str
            .replace(/[<>]/g, '') // Remove angle brackets
            .replace(/javascript:/gi, '') // Remove javascript: protocol
            .replace(/on\w+=/gi, '') // Remove event handlers
            .trim();
    };

    // Recursively sanitize object properties
    const sanitizeObject = (obj) => {
        for (let key in obj) {
            if (typeof obj[key] === 'string') {
                obj[key] = sanitizeString(obj[key]);
            } else if (typeof obj[key] === 'object' && obj[key] !== null) {
                sanitizeObject(obj[key]);
            }
        }
    };

    if (req.body) sanitizeObject(req.body);
    if (req.query) sanitizeObject(req.query);
    if (req.params) sanitizeObject(req.params);

    next();
}

// CSRF token generation and validation
function generateCSRFToken(req) {
    if (!req.session.csrfSecret) {
        req.session.csrfSecret = csrfSecret;
    }
    return csrfTokens.create(req.session.csrfSecret);
}

function validateCSRFToken(req) {
    const token = req.headers['x-csrf-token'] || req.body._csrf;
    const secret = req.session.csrfSecret;
    
    if (!token || !secret) {
        return false;
    }
    
    return csrfTokens.verify(secret, token);
}

// CSRF protection middleware
function csrfProtection(req, res, next) {
    console.log(`CSRF Check - Method: ${req.method}, Path: ${req.path}, URL: ${req.url}, OriginalURL: ${req.originalUrl}`);
    
    // Skip CSRF for GET requests, auth status checks, and public endpoints
    if (req.method === 'GET' || 
        req.path === '/auth/status' ||
        req.originalUrl === '/api/appointments' ||
        req.originalUrl === '/api/contact' ||
        req.path === '/appointments' ||
        req.path === '/contact') {
        console.log('CSRF: Skipping validation for this endpoint');
        return next();
    }
    
    console.log('CSRF: Validating token');
    if (!validateCSRFToken(req)) {
        console.log('CSRF: Token validation failed');
        return res.status(403).json({
            error: 'Invalid CSRF token',
            code: 'CSRF_INVALID'
        });
    }
    
    console.log('CSRF: Token validation passed');
    next();
}

// Get current admin info
function getAdminInfo() {
    return {
        username: adminCredentials.username,
        email: adminCredentials.email,
        lastLogin: adminCredentials.lastLogin,
        mustChangePassword: adminCredentials.mustChangePassword
    };
}

// Update admin credentials
async function updateAdminCredentials(updates) {
    if (updates.password) {
        updates.passwordHash = await hashPassword(updates.password);
        delete updates.password;
    }
    
    Object.assign(adminCredentials, updates);
    return true;
}

module.exports = {
    securityMiddleware,
    loginLimiter,
    sessionConfig,
    passwordValidation,
    usernameValidation,
    emailValidation,
    contentValidation,
    appointmentValidation,
    contactInfoValidation,
    handleValidationErrors,
    hashPassword,
    verifyPassword,
    requireAuth,
    sanitizeInput,
    isLockedOut,
    recordFailedAttempt,
    clearFailedAttempts,
    generateResetToken,
    validateResetToken,
    generateCSRFToken,
    validateCSRFToken,
    csrfProtection,
    getAdminInfo,
    updateAdminCredentials,
    adminCredentials,
    passwordResetTokens,
    SESSION_TIMEOUT
};