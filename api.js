// Sai Krupa Dental Care - Enhanced JSON API Backend
// Node.js Express server with real-time content management

const express = require('express');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const cors = require('cors');
const WebSocket = require('ws');
const http = require('http');
const session = require('express-session');
const multer = require('multer');
const cron = require('node-cron');
const fsExtra = require('fs-extra');

// Import authentication module
const {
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
} = require('./auth');

const { validationResult, body } = require('express-validator');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const BACKUPS_DIR = path.join(__dirname, 'backups');

// Multer configuration for file uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, UPLOADS_DIR);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ 
    storage: storage,
    limits: {
        fileSize: 5 * 1024 * 1024 // 5MB limit
    },
    fileFilter: function (req, file, cb) {
        // Accept images only
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('Only image files are allowed!'), false);
        }
    }
});

// Analytics data storage
let analyticsData = {
    pageViews: [],
    userSessions: new Map(),
    dailyStats: new Map(),
    appointmentStats: []
};

// Photo gallery storage
let clinicPhotos = [];

// Backup functions
async function createBackup() {
    try {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupFileName = `backup-${timestamp}.json`;
        const backupFilePath = path.join(BACKUPS_DIR, backupFileName);
        
        // Read current data
        const data = await readData();
        if (!data) {
            throw new Error('No data to backup');
        }
        
        // Include clinic photos in backup
        const backupData = {
            ...data,
            clinicPhotos: clinicPhotos,
            analyticsData: {
                pageViews: analyticsData.pageViews,
                dailyStats: Object.fromEntries(analyticsData.dailyStats),
                appointmentStats: analyticsData.appointmentStats
            },
            backupInfo: {
                created: new Date().toISOString(),
                version: '1.0.0'
            }
        };
        
        await fs.writeFile(backupFilePath, JSON.stringify(backupData, null, 2));
        console.log(`Backup created successfully: ${backupFileName}`);
        
        // Keep only last 10 backups
        await cleanupOldBackups();
        
        return backupFileName;
    } catch (error) {
        console.error('Error creating backup:', error);
        throw error;
    }
}

async function cleanupOldBackups() {
    try {
        const files = await fs.readdir(BACKUPS_DIR);
        const backupFiles = files
            .filter(file => file.startsWith('backup-') && file.endsWith('.json'))
            .map(file => ({
                name: file,
                path: path.join(BACKUPS_DIR, file),
                stats: fsSync.statSync(path.join(BACKUPS_DIR, file))
            }))
            .sort((a, b) => b.stats.mtime - a.stats.mtime);
        
        // Keep only the 10 most recent backups
        if (backupFiles.length > 10) {
            const filesToDelete = backupFiles.slice(10);
            for (const file of filesToDelete) {
                await fs.unlink(file.path);
                console.log(`Deleted old backup: ${file.name}`);
            }
        }
    } catch (error) {
        console.error('Error cleaning up old backups:', error);
    }
}

async function restoreBackup(backupFileName) {
    try {
        const backupFilePath = path.join(BACKUPS_DIR, backupFileName);
        const backupData = JSON.parse(await fs.readFile(backupFilePath, 'utf8'));
        
        // Restore main data
        const { clinicPhotos: restoredPhotos, analyticsData: restoredAnalytics, backupInfo, ...mainData } = backupData;
        await writeData(mainData);
        
        // Restore clinic photos if available
        if (restoredPhotos) {
            clinicPhotos = restoredPhotos;
        }
        
        // Restore analytics data if available
        if (restoredAnalytics) {
            analyticsData.pageViews = restoredAnalytics.pageViews || [];
            analyticsData.dailyStats = new Map(Object.entries(restoredAnalytics.dailyStats || {}));
            analyticsData.appointmentStats = restoredAnalytics.appointmentStats || [];
        }
        
        console.log(`Backup restored successfully from: ${backupFileName}`);
        return true;
    } catch (error) {
        console.error('Error restoring backup:', error);
        throw error;
    }
}

// Analytics helper functions
function trackPageView(req, page) {
    const timestamp = new Date().toISOString();
    const dayKey = timestamp.split('T')[0];
    
    const pageView = {
        timestamp,
        page,
        ip: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent'),
        referer: req.get('Referer')
    };
    
    analyticsData.pageViews.push(pageView);
    
    // Update daily stats
    if (!analyticsData.dailyStats.has(dayKey)) {
        analyticsData.dailyStats.set(dayKey, { views: 0, uniqueIPs: new Set() });
    }
    
    const dayStats = analyticsData.dailyStats.get(dayKey);
    dayStats.views++;
    dayStats.uniqueIPs.add(pageView.ip);
    
    // Limit stored page views to last 1000 entries
    if (analyticsData.pageViews.length > 1000) {
        analyticsData.pageViews = analyticsData.pageViews.slice(-1000);
    }
}

function getAnalyticsSummary(days = 30) {
    const now = new Date();
    const pastDays = Array.from({ length: days }, (_, i) => {
        const date = new Date(now);
        date.setDate(date.getDate() - i);
        return date.toISOString().split('T')[0];
    }).reverse();
    
    const summary = {
        totalViews: analyticsData.pageViews.length,
        dailyViews: [],
        topPages: {},
        totalUniqueVisitors: 0
    };
    
    // Calculate daily views and unique visitors
    const allUniqueIPs = new Set();
    
    pastDays.forEach(day => {
        const dayStats = analyticsData.dailyStats.get(day);
        if (dayStats) {
            summary.dailyViews.push({
                date: day,
                views: dayStats.views,
                uniqueVisitors: dayStats.uniqueIPs.size
            });
            dayStats.uniqueIPs.forEach(ip => allUniqueIPs.add(ip));
        } else {
            summary.dailyViews.push({
                date: day,
                views: 0,
                uniqueVisitors: 0
            });
        }
    });
    
    summary.totalUniqueVisitors = allUniqueIPs.size;
    
    // Calculate top pages
    analyticsData.pageViews.forEach(view => {
        summary.topPages[view.page] = (summary.topPages[view.page] || 0) + 1;
    });
    
    return summary;
}

// Apply security middleware
app.use(securityMiddleware);

// Session middleware
app.use(session(sessionConfig));

// CORS configuration
app.use(cors({
    origin: process.env.NODE_ENV === 'production' ? false : true,
    credentials: true
}));

// Body parsing middleware with size limits
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Input sanitization middleware
app.use(sanitizeInput);

// Serve static files (CSS, JS, images, etc.)
app.use(express.static('.'));

// Store WebSocket connections for real-time updates
let wsConnections = [];

// In-memory data storage (in production, use a proper database)
let appointments = [];
let contactMessages = [];
let services = [
    { id: 1, name: 'General Checkup', description: 'Comprehensive dental examination', price: 'Contact for pricing' },
    { id: 2, name: 'Teeth Cleaning', description: 'Professional dental cleaning', price: 'Contact for pricing' },
    { id: 3, name: 'Tooth Filling', description: 'Cavity treatment and filling', price: 'Contact for pricing' },
    { id: 4, name: 'Root Canal', description: 'Root canal treatment', price: 'Contact for pricing' },
    { id: 5, name: 'Teeth Whitening', description: 'Professional teeth whitening', price: 'Contact for pricing' },
    { id: 6, name: 'Dental Implants', description: 'Tooth replacement with implants', price: 'Contact for pricing' }
];

// Helper functions for content management
async function readData() {
    try {
        const data = await fs.readFile(DATA_FILE, 'utf8');
        return JSON.parse(data);
    } catch (error) {
        console.error('Error reading data:', error);
        return null;
    }
}

async function writeData(data) {
    try {
        await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error('Error writing data:', error);
        return false;
    }
}

// Helper function to broadcast content updates via WebSocket
function broadcastContentUpdate(section, data = null) {
    const message = {
        type: 'update',
        section: section,
        data: data,
        timestamp: new Date().toISOString()
    };
    
    wsConnections.forEach(ws => {
        if (ws.readyState === 1) { // WebSocket.OPEN
            ws.send(JSON.stringify(message));
        }
    });
    
    console.log(`Broadcasted update for section: ${section}`);
}

// Initialize lifetime appointments counter by counting existing completed appointments
async function initializeLifetimeCounter() {
    try {
        const data = await readData();
        if (!data) return;

        // Count existing completed appointments
        const completedCount = appointments.filter(appointment => 
            appointment.status === 'completed'
        ).length;

        // Update systemStats if needed
        if (!data.systemStats) {
            data.systemStats = { 
                lifetimeAppointments: completedCount, 
                lastUpdated: new Date().toISOString() 
            };
        } else {
            data.systemStats.lifetimeAppointments = completedCount;
            data.systemStats.lastUpdated = new Date().toISOString();
        }

        await writeData(data);
        console.log(`Initialized lifetime appointments counter: ${completedCount} completed appointments`);
    } catch (error) {
        console.error('Error initializing lifetime counter:', error);
    }
}

// API Routes

// Public Appointments endpoint (no CSRF required)
app.post('/api/appointments', async (req, res) => {
    const { fullName, phoneNumber, preferredDate, serviceId, message } = req.body;
    
    // Basic validation
    if (!fullName || !phoneNumber || !preferredDate) {
        return res.status(400).json({
            success: false,
            message: 'Full name, phone number, and preferred date are required'
        });
    }

    const appointment = {
        id: generateAppointmentId(),
        fullName,
        phoneNumber,
        preferredDate,
        serviceId: serviceId || null,
        message: message || '',
        status: 'pending',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };

    appointments.push(appointment);

    // Broadcast new appointment to admin dashboard
    broadcastContentUpdate('appointment', {
        type: 'new_appointment',
        appointment: appointment,
        totalPending: appointments.filter(a => a.status === 'pending').length
    });

    res.status(201).json({
        success: true,
        message: 'Appointment booked successfully! Please note down your appointment ID as it is a one-time generated unique number.',
        data: appointment,
        appointmentId: appointment.id
    });
});

// Authentication Routes
// Admin login endpoint
app.post('/api/auth/login', loginLimiter, [
    usernameValidation,
    passwordValidation
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: 'Invalid input',
                details: errors.array()
            });
        }

        const { username, password } = req.body;
        const clientIP = req.ip;

        // Check if IP is locked out
        if (isLockedOut(clientIP)) {
            return res.status(429).json({
                error: 'Account temporarily locked due to too many failed attempts. Please try again later.',
                lockoutTime: 15 * 60 // seconds
            });
        }

        // Verify credentials
        if (username !== adminCredentials.username) {
            recordFailedAttempt(clientIP);
            return res.status(401).json({
                error: 'Invalid credentials'
            });
        }

        const isValidPassword = await verifyPassword(password, adminCredentials.passwordHash);
        if (!isValidPassword) {
            recordFailedAttempt(clientIP);
            return res.status(401).json({
                error: 'Invalid credentials'
            });
        }

        // Clear failed attempts on successful login
        clearFailedAttempts(clientIP);

        // Create session
        req.session.isAuthenticated = true;
        req.session.username = username;
        req.session.loginTime = Date.now();
        req.session.lastActivity = Date.now();

        // Update last login time
        adminCredentials.lastLogin = new Date().toISOString();

        res.json({
            success: true,
            message: 'Login successful',
            user: {
                username: adminCredentials.username,
                email: adminCredentials.email,
                lastLogin: adminCredentials.lastLogin,
                mustChangePassword: adminCredentials.mustChangePassword
            }
        });

    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// Admin logout endpoint
app.post('/api/auth/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error('Logout error:', err);
            return res.status(500).json({
                error: 'Error logging out'
            });
        }
        
        res.clearCookie('adminSessionId');
        res.json({
            success: true,
            message: 'Logged out successfully'
        });
    });
});

// Check authentication status
app.get('/api/auth/status', (req, res) => {
    if (req.session && req.session.isAuthenticated) {
        res.json({
            authenticated: true,
            user: {
                username: adminCredentials.username,
                email: adminCredentials.email,
                lastLogin: adminCredentials.lastLogin,
                mustChangePassword: adminCredentials.mustChangePassword
            },
            csrfToken: generateCSRFToken(req) // Include CSRF token
        });
    } else {
        res.json({
            authenticated: false,
            csrfToken: generateCSRFToken(req) // Include CSRF token for login
        });
    }
});

// Password reset request
app.post('/api/auth/reset-request', [emailValidation], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: 'Invalid email format',
                details: errors.array()
            });
        }

        const { email } = req.body;

        // Check if email matches admin email
        if (email !== adminCredentials.email) {
            // Don't reveal if email exists or not for security
            return res.json({
                success: true,
                message: 'If the email exists, a reset link has been sent.'
            });
        }

        // Generate reset token
        const resetToken = generateResetToken();
        passwordResetTokens.set(resetToken, {
            email: email,
            createdAt: Date.now()
        });

        // In a real application, you would send an email here
        // For demo purposes, we'll return the token (remove in production)
        res.json({
            success: true,
            message: 'Password reset token generated',
            resetToken: resetToken // Remove this in production
        });

    } catch (error) {
        console.error('Password reset request error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// Password reset confirmation
app.post('/api/auth/reset-confirm', [passwordValidation], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: 'Invalid password format',
                details: errors.array()
            });
        }

        const { token, newPassword } = req.body;

        if (!validateResetToken(token)) {
            return res.status(400).json({
                error: 'Invalid or expired reset token'
            });
        }

        // Update password
        await updateAdminCredentials({
            password: newPassword,
            mustChangePassword: false
        });

        // Remove used token
        passwordResetTokens.delete(token);

        res.json({
            success: true,
            message: 'Password reset successfully'
        });

    } catch (error) {
        console.error('Password reset confirmation error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// Change password (authenticated users)
app.post('/api/auth/change-password', requireAuth, csrfProtection, [
    body('currentPassword')
        .notEmpty()
        .withMessage('Current password is required'),
    body('newPassword')
        .isLength({ min: 8 })
        .withMessage('New password must be at least 8 characters long')
        .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
        .withMessage('New password must contain at least one uppercase letter, one lowercase letter, one number, and one special character')
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: 'Invalid input',
                message: errors.array()[0].msg,
                details: errors.array()
            });
        }

        const { currentPassword, newPassword } = req.body;

        // Check if new password is different from current
        if (currentPassword === newPassword) {
            return res.status(400).json({
                error: 'New password must be different from current password',
                message: 'New password must be different from current password'
            });
        }

        // Verify current password
        const isValidPassword = await verifyPassword(currentPassword, adminCredentials.passwordHash);
        if (!isValidPassword) {
            return res.status(401).json({
                error: 'Current password is incorrect',
                message: 'Current password is incorrect'
            });
        }

        // Update password
        await updateAdminCredentials({
            password: newPassword,
            mustChangePassword: false
        });

        // Log the password change
        console.log(`Admin password changed successfully at ${new Date().toISOString()}`);

        res.json({
            success: true,
            message: 'Password changed successfully'
        });

    } catch (error) {
        console.error('Change password error:', error);
        res.status(500).json({
            error: 'Internal server error',
            message: 'An error occurred while changing the password'
        });
    }
});

// Get all services
app.get('/api/services', (req, res) => {
    res.json({
        success: true,
        data: services
    });
});

// Get specific service
app.get('/api/services/:id', (req, res) => {
    const service = services.find(s => s.id === parseInt(req.params.id));
    if (!service) {
        return res.status(404).json({
            success: false,
            message: 'Service not found'
        });
    }
    res.json({
        success: true,
        data: service
    });
});

// Book appointment
// Function to generate unique 6-digit appointment ID
function generateAppointmentId() {
    let id;
    do {
        id = Math.floor(100000 + Math.random() * 900000); // Generate 6-digit number
    } while (appointments.some(appointment => appointment.id === id)); // Ensure uniqueness
    return id;
}

// Public appointment status lookup endpoint (no authentication required)
app.get('/api/appointments/lookup', async (req, res) => {
    const { phone } = req.query;
    
    // Validate phone number is provided
    if (!phone) {
        return res.status(400).json({
            success: false,
            message: 'Phone number is required'
        });
    }
    
    // Clean phone number (remove +91 prefix if present)
    const cleanPhone = phone.replace(/^\+91\s*/, '');
    
    // Strict validation: must be exactly 10 digits
    if (!/^\d{10}$/.test(cleanPhone)) {
        return res.status(400).json({
            success: false,
            message: 'Invalid phone number format. Must be 10 digits.'
        });
    }
    
    // Filter appointments by exact phone number match
    const userAppointments = appointments.filter(a => a.phoneNumber === cleanPhone);
    
    if (userAppointments.length === 0) {
        return res.status(404).json({
            success: false,
            message: 'No appointments found for this phone number.'
        });
    }
    
    // Return only necessary information (don't expose admin notes)
    const safeAppointments = userAppointments.map(apt => ({
        id: apt.id,
        fullName: apt.fullName,
        phoneNumber: apt.phoneNumber,
        preferredDate: apt.preferredDate,
        status: apt.status,
        message: apt.message,
        createdAt: apt.createdAt
    }));
    
    res.json({
        success: true,
        data: safeAppointments
    });
});

// Get all appointments (admin endpoint)
app.get('/api/appointments', requireAuth, async (req, res) => {
    const { status, phone } = req.query;
    
    // Validate phone number format if provided
    if (phone) {
        // Clean phone number (remove +91 prefix if present)
        const cleanPhone = phone.replace(/^\+91\s*/, '');
        
        // Strict validation: must be exactly 10 digits
        if (!/^\d{10}$/.test(cleanPhone)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid phone number format. Must be 10 digits.',
                data: [],
                stats: null
            });
        }
        
        // Filter appointments by exact phone number match
        const filteredAppointments = appointments.filter(a => a.phoneNumber === cleanPhone);
        
        // Apply status filter if provided
        let finalAppointments = filteredAppointments;
        if (status) {
            finalAppointments = filteredAppointments.filter(a => a.status === status);
        }
        
        // Only return stats for the filtered appointments (not all appointments)
        const appointmentStats = {
            pending: filteredAppointments.filter(a => a.status === 'pending').length,
            active: filteredAppointments.filter(a => a.status === 'active').length,
            review: filteredAppointments.filter(a => a.status === 'review').length,
            completed: filteredAppointments.filter(a => a.status === 'completed').length,
            rejected: filteredAppointments.filter(a => a.status === 'rejected').length,
            total: filteredAppointments.length
        };
        
        return res.json({
            success: true,
            data: finalAppointments,
            stats: appointmentStats
        });
    }
    
    // If no phone number provided, return all appointments (for admin use)
    let filteredAppointments = appointments;
    
    // Filter by status if provided
    if (status) {
        filteredAppointments = appointments.filter(a => a.status === status);
    }

    // Get lifetime appointments count from persistent storage
    let lifetimeAppointments = 0;
    try {
        const data = await readData();
        lifetimeAppointments = data.systemStats?.lifetimeAppointments || 0;
    } catch (error) {
        console.error('Error reading lifetime appointments:', error);
    }

    // Group appointments by status for dashboard
    const appointmentStats = {
        pending: appointments.filter(a => a.status === 'pending').length,
        active: appointments.filter(a => a.status === 'active').length,
        review: appointments.filter(a => a.status === 'review').length,
        completed: appointments.filter(a => a.status === 'completed').length,
        rejected: appointments.filter(a => a.status === 'rejected').length,
        total: appointments.length,
        lifetimeAppointments: lifetimeAppointments
    };

    res.json({
        success: true,
        data: filteredAppointments,
        stats: appointmentStats
    });
});

// Get single appointment by ID (for status lookup)
app.get('/api/appointments/:id', requireAuth, (req, res) => {
    const appointmentId = parseInt(req.params.id);
    
    const appointment = appointments.find(a => a.id === appointmentId);
    
    if (!appointment) {
        return res.status(404).json({
            success: false,
            message: 'Appointment not found'
        });
    }

    res.json({
        success: true,
        data: appointment
    });
});

// Update appointment status
app.patch('/api/appointments/:id', requireAuth, csrfProtection, appointmentValidation, handleValidationErrors, async (req, res) => {
    const { status, adminNotes } = req.body;
    const appointment = appointments.find(a => a.id === parseInt(req.params.id));
    
    if (!appointment) {
        return res.status(404).json({
            success: false,
            message: 'Appointment not found'
        });
    }

    const oldStatus = appointment.status;
    appointment.status = status;
    appointment.updatedAt = new Date().toISOString();
    if (adminNotes) {
        appointment.adminNotes = adminNotes;
    }

    // Increment lifetime appointments counter when appointment is marked as completed
    if (status === 'completed' && oldStatus !== 'completed') {
        try {
            const data = await readData();
            if (!data.systemStats) {
                data.systemStats = { lifetimeAppointments: 0, lastUpdated: new Date().toISOString() };
            }
            data.systemStats.lifetimeAppointments += 1;
            data.systemStats.lastUpdated = new Date().toISOString();
            await writeData(data);
        } catch (error) {
            console.error('Error updating lifetime appointments counter:', error);
        }
    }

    // Broadcast appointment status update
    broadcastContentUpdate('appointment', {
        type: 'status_update',
        appointment: appointment,
        oldStatus: oldStatus,
        newStatus: status
    });

    res.json({
        success: true,
        message: 'Appointment status updated',
        data: appointment
    });
});

// Delete appointment
app.delete('/api/appointments/:id', requireAuth, (req, res) => {
    const appointmentIndex = appointments.findIndex(a => a.id === parseInt(req.params.id));
    
    if (appointmentIndex === -1) {
        return res.status(404).json({
            success: false,
            message: 'Appointment not found'
        });
    }

    const deletedAppointment = appointments.splice(appointmentIndex, 1)[0];

    // Broadcast appointment deletion
    broadcastContentUpdate('appointment', {
        type: 'appointment_deleted',
        appointmentId: deletedAppointment.id
    });

    res.json({
        success: true,
        message: 'Appointment deleted successfully',
        data: deletedAppointment
    });
});

// Photo Gallery Endpoints

// Upload clinic photos (admin only)
app.post('/api/photos/upload', requireAuth, upload.array('photos', 10), async (req, res) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No photos uploaded'
            });
        }
        
        const uploadedPhotos = req.files.map(file => ({
            id: Date.now() + Math.random(),
            filename: file.filename,
            originalName: file.originalname,
            size: file.size,
            mimetype: file.mimetype,
            uploadedAt: new Date().toISOString(),
            url: `/uploads/${file.filename}`
        }));
        
        clinicPhotos.push(...uploadedPhotos);
        
        // Broadcast photo update
        broadcastContentUpdate('photos', {
            type: 'photos_uploaded',
            photos: uploadedPhotos
        });
        
        res.json({
            success: true,
            message: `${uploadedPhotos.length} photo(s) uploaded successfully`,
            data: uploadedPhotos
        });
        
    } catch (error) {
        console.error('Photo upload error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to upload photos'
        });
    }
});

// Get all clinic photos
app.get('/api/photos', (req, res) => {
    res.json({
        success: true,
        data: clinicPhotos
    });
});

// Delete photo (admin only)
app.delete('/api/photos/:id', requireAuth, async (req, res) => {
    try {
        const photoId = parseFloat(req.params.id);
        const photoIndex = clinicPhotos.findIndex(photo => photo.id === photoId);
        
        if (photoIndex === -1) {
            return res.status(404).json({
                success: false,
                message: 'Photo not found'
            });
        }
        
        const photo = clinicPhotos[photoIndex];
        
        // Delete file from filesystem
        try {
            await fs.unlink(path.join(UPLOADS_DIR, photo.filename));
        } catch (error) {
            console.error('Error deleting file:', error);
        }
        
        // Remove from array
        clinicPhotos.splice(photoIndex, 1);
        
        // Broadcast photo deletion
        broadcastContentUpdate('photos', {
            type: 'photo_deleted',
            photoId: photoId
        });
        
        res.json({
            success: true,
            message: 'Photo deleted successfully'
        });
        
    } catch (error) {
        console.error('Photo deletion error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete photo'
        });
    }
});

// Serve uploaded images
app.use('/uploads', express.static(UPLOADS_DIR));

// Analytics Endpoints

// Get analytics dashboard data (admin only)
app.get('/api/analytics', requireAuth, (req, res) => {
    try {
        const { days = 30 } = req.query;
        const summary = getAnalyticsSummary(parseInt(days));
        
        res.json({
            success: true,
            data: {
                summary,
                recentViews: analyticsData.pageViews.slice(-100), // Last 100 page views
                appointmentStats: analyticsData.appointmentStats
            }
        });
    } catch (error) {
        console.error('Analytics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get analytics data'
        });
    }
});

// Enhanced tracking endpoint with analytics
app.post('/api/analytics/track', (req, res) => {
    try {
        const { page, event, data } = req.body;
        
        if (!page) {
            return res.status(400).json({
                success: false,
                message: 'Page parameter is required'
            });
        }
        
        // Track page view
        trackPageView(req, page);
        
        // Track specific events if provided
        if (event) {
            const eventData = {
                timestamp: new Date().toISOString(),
                event,
                page,
                data: data || {},
                ip: req.ip || req.connection.remoteAddress,
                userAgent: req.get('User-Agent')
            };
            
            if (event === 'appointment_started') {
                analyticsData.appointmentStats.push(eventData);
            }
        }
        
        res.json({
            success: true,
            message: 'Analytics data recorded'
        });
        
    } catch (error) {
        console.error('Analytics tracking error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to record analytics'
        });
    }
});

// Backup System Endpoints

// Create backup (admin only)
app.post('/api/backup/create', requireAuth, async (req, res) => {
    try {
        const backupFileName = await createBackup();
        res.json({
            success: true,
            message: 'Backup created successfully',
            filename: backupFileName
        });
    } catch (error) {
        console.error('Backup creation error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create backup'
        });
    }
});

// List all backups (admin only)
app.get('/api/backup/list', requireAuth, async (req, res) => {
    try {
        const files = await fs.readdir(BACKUPS_DIR);
        const backupFiles = await Promise.all(
            files
                .filter(file => file.startsWith('backup-') && file.endsWith('.json'))
                .map(async file => {
                    const filePath = path.join(BACKUPS_DIR, file);
                    const stats = await fs.stat(filePath);
                    return {
                        filename: file,
                        size: stats.size,
                        created: stats.birthtime.toISOString(),
                        modified: stats.mtime.toISOString()
                    };
                })
        );
        
        // Sort by creation date (newest first)
        backupFiles.sort((a, b) => new Date(b.created) - new Date(a.created));
        
        res.json({
            success: true,
            data: backupFiles
        });
    } catch (error) {
        console.error('Backup list error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to list backups'
        });
    }
});

// Restore backup (admin only)
app.post('/api/backup/restore', requireAuth, async (req, res) => {
    try {
        const { filename } = req.body;
        
        if (!filename) {
            return res.status(400).json({
                success: false,
                message: 'Backup filename is required'
            });
        }
        
        await restoreBackup(filename);
        
        // Broadcast full data update after restore
        const data = await readData();
        broadcastContentUpdate('all', data);
        
        res.json({
            success: true,
            message: 'Backup restored successfully'
        });
    } catch (error) {
        console.error('Backup restore error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to restore backup'
        });
    }
});

// Delete backup (admin only)
app.delete('/api/backup/:filename', requireAuth, async (req, res) => {
    try {
        const filename = req.params.filename;
        const filePath = path.join(BACKUPS_DIR, filename);
        
        // Verify file exists and is a backup file
        if (!filename.startsWith('backup-') || !filename.endsWith('.json')) {
            return res.status(400).json({
                success: false,
                message: 'Invalid backup filename'
            });
        }
        
        await fs.unlink(filePath);
        
        res.json({
            success: true,
            message: 'Backup deleted successfully'
        });
    } catch (error) {
        console.error('Backup deletion error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete backup'
        });
    }
});

// Tracking and Analytics endpoint (legacy support)
app.post('/api/tracking', (req, res) => {
    try {
        const { eventType, sessionId, userId, timestamp, data } = req.body;
        
        // Basic validation
        if (!eventType || !sessionId || !timestamp) {
            return res.status(400).json({
                success: false,
                message: 'Missing required tracking fields'
            });
        }

        // Create tracking entry
        const trackingEntry = {
            id: Date.now() + Math.random(),
            eventType,
            sessionId,
            userId: userId || 'anonymous',
            timestamp,
            data: data || {},
            ip: req.ip || req.connection.remoteAddress,
            userAgent: req.get('User-Agent'),
            createdAt: new Date().toISOString()
        };

        // Log tracking data (in production, you'd save to database)
        console.log('Tracking Event:', {
            type: eventType,
            session: sessionId,
            user: userId,
            timestamp: timestamp
        });

        // For appointment-related events, broadcast to admin dashboard
        if (eventType === 'appointment') {
            broadcastContentUpdate('tracking', {
                type: 'appointment_tracking',
                event: trackingEntry
            });
        }

        res.status(200).json({
            success: true,
            message: 'Tracking data received'
        });

    } catch (error) {
        console.error('Tracking endpoint error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to process tracking data'
        });
    }
});

// Contact form submission
app.post('/api/contact', (req, res) => {
    const { name, email, phone, subject, message } = req.body;
    
    if (!name || !email || !message) {
        return res.status(400).json({
            success: false,
            message: 'Name, email, and message are required'
        });
    }

    const contactMessage = {
        id: contactMessages.length + 1,
        name,
        email,
        phone: phone || '',
        subject: subject || 'General Inquiry',
        message,
        createdAt: new Date().toISOString()
    };

    contactMessages.push(contactMessage);

    res.status(201).json({
        success: true,
        message: 'Message sent successfully! We will get back to you soon.',
        data: contactMessage
    });
});

// Get clinic information
app.get('/api/clinic-info', (req, res) => {
    res.json({
        success: true,
        data: {
            name: "Sai Krupa Dental Care",
            address: "Main Road, Borigumma, Koraput, Odisha",
            phone: "+91 9876543210",
            email: "contact@saikrupadentalcare.com",
            hours: {
                monday: "9:00 AM - 7:00 PM",
                tuesday: "9:00 AM - 7:00 PM",
                wednesday: "9:00 AM - 7:00 PM",
                thursday: "9:00 AM - 7:00 PM",
                friday: "9:00 AM - 7:00 PM",
                saturday: "9:00 AM - 7:00 PM",
                sunday: "Closed"
            },
            emergencyPhone: "+91 9876543210",
            socialMedia: {
                facebook: "https://facebook.com/saikrupadentalcare",
                instagram: "https://instagram.com/saikrupadentalcare",
                twitter: "https://twitter.com/saikrupadentalcare"
            }
        }
    });
});

// Get FAQ data
app.get('/api/faq', (req, res) => {
    const faqs = [
        {
            id: 1,
            question: "How often should I visit the dentist?",
            answer: "We recommend visiting the dentist every 6 months for regular check-ups and cleanings. However, some patients may need more frequent visits based on their oral health condition."
        },
        {
            id: 2,
            question: "Do you accept insurance?",
            answer: "Yes, we accept most major dental insurance plans. Please contact our office to verify if your specific insurance plan is accepted."
        },
        {
            id: 3,
            question: "Is treatment painful?",
            answer: "We use modern techniques and anesthesia to ensure your comfort during treatment. Most procedures are painless, and we'll discuss pain management options for any procedure."
        },
        {
            id: 4,
            question: "What if I have a dental emergency?",
            answer: "For dental emergencies, please call our emergency line at +91 9876543210. We provide emergency services and will see you as soon as possible."
        },
        {
            id: 5,
            question: "How much does a consultation cost?",
            answer: "Initial consultation costs ₹300. This includes a comprehensive examination and treatment planning. The fee is often applied toward your treatment cost."
        }
    ];
    
    res.json({
        success: true,
        data: faqs
    });
});

// Contact Information Management API Routes

// Validation schemas for contact information
const contactValidationSchema = {
    heading: {
        type: 'string',
        minLength: 1,
        maxLength: 100,
        required: true
    },
    items: {
        type: 'array',
        required: true,
        items: {
            icon: { type: 'string', required: true },
            title: { type: 'string', required: true },
            content: { type: 'string', required: true }
        }
    }
};

// Input validation function
function validateContactData(data) {
    const errors = [];
    
    // Validate heading
    if (!data.heading || typeof data.heading !== 'string') {
        errors.push('Heading is required and must be a string');
    } else if (data.heading.trim().length < 1 || data.heading.length > 100) {
        errors.push('Heading must be between 1 and 100 characters');
    }
    
    // Validate items array
    if (!data.items || !Array.isArray(data.items)) {
        errors.push('Items must be an array');
    } else {
        data.items.forEach((item, index) => {
            // More lenient icon validation - allow any non-empty string including emojis
            if (!item.icon || typeof item.icon !== 'string' || item.icon.trim().length === 0) {
                errors.push(`Item ${index + 1}: Icon is required and must be a non-empty string`);
            }
            if (!item.title || typeof item.title !== 'string' || item.title.trim().length === 0) {
                errors.push(`Item ${index + 1}: Title is required and must be a non-empty string`);
            }
            if (!item.content || typeof item.content !== 'string' || item.content.trim().length === 0) {
                errors.push(`Item ${index + 1}: Content is required and must be a non-empty string`);
            }
            
            // Validate specific contact fields only if content is not empty
            if (item.title === 'Phone:' && item.content && item.content.trim()) {
                const phoneRegex = /^[\+]?[1-9][\d\s\-\(\)]{8,15}$/;
                if (!phoneRegex.test(item.content.replace(/[\s\-\(\)]/g, ''))) {
                    errors.push(`Item ${index + 1}: Invalid phone number format`);
                }
            }
            
            if (item.title === 'Email:' && item.content && item.content.trim()) {
                const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                if (!emailRegex.test(item.content)) {
                    errors.push(`Item ${index + 1}: Invalid email format`);
                }
            }
        });
    }
    
    return errors;
}

// Sanitize input data
function sanitizeContactData(data) {
    return {
        heading: data.heading ? data.heading.trim() : '',
        items: data.items ? data.items.map(item => ({
            icon: item.icon ? item.icon.trim() : '',
            title: item.title ? item.title.trim() : '',
            content: item.content ? item.content.trim() : ''
        })) : []
    };
}

// Get contact information (public endpoint)
app.get('/api/contact', async (req, res) => {
    try {
        const data = await readData();
        if (data && data.contact) {
            res.json({ 
                success: true, 
                data: data.contact,
                timestamp: new Date().toISOString()
            });
        } else {
            // Return default contact structure
            res.json({
                success: true,
                data: {
                    heading: "Reach out to us",
                    items: [
                        { icon: "📍", title: "Address:", content: "Main Road, Borigumma, Koraput, Odisha" },
                        { icon: "📞", title: "Phone:", content: "+91 9876543210" },
                        { icon: "✉️", title: "Email:", content: "contact@saikrupadentalcare.com" },
                        { icon: "🕐", title: "Hours:", content: "Mon - Sat: 9 AM - 7 PM" }
                    ]
                }
            });
        }
    } catch (error) {
        console.error('Error fetching contact info:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Internal server error' 
        });
    }
});

// Get contact information (admin-only endpoint)
// Protected admin endpoints - require authentication
app.get('/api/contact-info', requireAuth, async (req, res) => {
    try {
        const data = await readData();
        if (data && data.contact) {
            res.json({ 
                success: true, 
                data: data.contact,
                timestamp: new Date().toISOString()
            });
        } else {
            res.status(404).json({ 
                success: false, 
                error: 'Contact information not found' 
            });
        }
    } catch (error) {
        console.error('Error fetching contact info:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Internal server error' 
        });
    }
});

// Update contact info
app.put('/api/contact-info', requireAuth, contactInfoValidation, handleValidationErrors, async (req, res) => {
    try {
        // Sanitize input data
        const sanitizedData = sanitizeContactData(req.body);
        
        // Validate input data
        const validationErrors = validateContactData(sanitizedData);
        if (validationErrors.length > 0) {
            return res.status(400).json({
                success: false,
                error: 'Validation failed',
                details: validationErrors
            });
        }
        
        // Read current data
        const data = await readData();
        if (!data) {
            return res.status(500).json({ 
                success: false, 
                error: 'Failed to read current data' 
            });
        }
        
        // Update contact section
        data.contact = {
            ...data.contact,
            ...sanitizedData,
            lastUpdated: new Date().toISOString()
        };
        
        // Write updated data
        const success = await writeData(data);
        if (success) {
            // Broadcast update to all connected clients
            broadcastContentUpdate('contact', data.contact);
            
            res.json({ 
                success: true, 
                data: data.contact,
                message: 'Contact information updated successfully'
            });
        } else {
            res.status(500).json({ 
                success: false, 
                error: 'Failed to save contact information' 
            });
        }
    } catch (error) {
        console.error('Error updating contact info:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Internal server error' 
        });
    }
});

// Update specific contact field
app.patch('/api/contact-info/:field', requireAuth, async (req, res) => {
    try {
        const field = req.params.field;
        const { value } = req.body;
        
        if (!value || typeof value !== 'string') {
            return res.status(400).json({
                success: false,
                error: 'Value is required and must be a string'
            });
        }
        
        const data = await readData();
        if (!data || !data.contact) {
            return res.status(404).json({ 
                success: false, 
                error: 'Contact information not found' 
            });
        }
        
        // Find and update the specific field
        const itemIndex = data.contact.items.findIndex(item => 
            item.title.toLowerCase().includes(field.toLowerCase())
        );
        
        if (itemIndex === -1) {
            return res.status(404).json({
                success: false,
                error: `Contact field '${field}' not found`
            });
        }
        
        // Validate specific field types
        if (field === 'phone') {
            const phoneRegex = /^[\+]?[1-9][\d]{0,15}$/;
            if (!phoneRegex.test(value.replace(/[\s\-\(\)]/g, ''))) {
                return res.status(400).json({
                    success: false,
                    error: 'Invalid phone number format'
                });
            }
        }
        
        if (field === 'email') {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(value)) {
                return res.status(400).json({
                    success: false,
                    error: 'Invalid email format'
                });
            }
        }
        
        // Update the field
        data.contact.items[itemIndex].content = value.trim();
        data.contact.lastUpdated = new Date().toISOString();
        
        const success = await writeData(data);
        if (success) {
            broadcastContentUpdate('contact', data.contact);
            res.json({ 
                success: true, 
                data: data.contact,
                message: `${field} updated successfully`
            });
        } else {
            res.status(500).json({ 
                success: false, 
                error: 'Failed to save contact information' 
            });
        }
    } catch (error) {
        console.error('Error updating contact field:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Internal server error' 
        });
    }
});

// Reset contact information to defaults
app.post('/api/contact-info/reset', requireAuth, async (req, res) => {
    try {
        const data = await readData();
        if (!data) {
            return res.status(500).json({ 
                success: false, 
                error: 'Failed to read current data' 
            });
        }
        
        // Reset to default contact structure
        data.contact = {
            heading: "Reach out to us",
            items: [
                {
                    icon: "📍",
                    title: "Address:",
                    content: "Main Road, Borigumma, Koraput, Odisha"
                },
                {
                    icon: "📞",
                    title: "Phone:",
                    content: "+91 9876543210"
                },
                {
                    icon: "✉️",
                    title: "Email:",
                    content: "contact@saikrupadentalcare.com"
                },
                {
                    icon: "🕐",
                    title: "Hours:",
                    content: "Mon - Sat: 9 AM - 7 PM"
                }
            ],
            lastUpdated: new Date().toISOString()
        };
        
        const success = await writeData(data);
        if (success) {
            broadcastContentUpdate('contact', data.contact);
            res.json({ 
                success: true, 
                data: data.contact,
                message: 'Contact information reset to defaults'
            });
        } else {
            res.status(500).json({ 
                success: false, 
                error: 'Failed to reset contact information' 
            });
        }
    } catch (error) {
        console.error('Error resetting contact info:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Internal server error' 
        });
    }
});

// Get all content (public endpoint for frontend)
app.get('/api/content', async (req, res) => {
    const data = await readData();
    if (data) {
        res.json({ success: true, data: data });
    } else {
        res.status(500).json({ success: false, error: 'Failed to read content' });
    }
});

// Get specific section (public endpoint for frontend)
app.get('/api/content/:section', async (req, res) => {
    const data = await readData();
    const section = req.params.section;
    
    if (data && data[section]) {
        res.json({ success: true, data: data[section] });
    } else {
        res.status(404).json({ success: false, error: 'Section not found' });
    }
});

// Update content section
app.put('/api/content/:section', requireAuth, contentValidation, handleValidationErrors, async (req, res) => {
    const data = await readData();
    const section = req.params.section;
    
    if (!data) {
        return res.status(500).json({ success: false, error: 'Failed to read content' });
    }
    
    if (!data[section]) {
        return res.status(404).json({ success: false, error: 'Section not found' });
    }
    
    // Update the section
    data[section] = { ...data[section], ...req.body };
    
    const success = await writeData(data);
    if (success) {
        // Broadcast update to all connected clients
        broadcastContentUpdate(section, data[section]);
        res.json({ success: true, data: data[section] });
    } else {
        res.status(500).json({ success: false, error: 'Failed to update content' });
    }
});

// Update all content
app.put('/api/content', requireAuth, contentValidation, handleValidationErrors, async (req, res) => {
    const success = await writeData(req.body);
    if (success) {
        // Broadcast full update
        broadcastContentUpdate('all', req.body);
        res.json({ success: true });
    } else {
        res.status(500).json({ success: false, error: 'Failed to update content' });
    }
});

// Add FAQ item
app.post('/api/content/faq/items', requireAuth, contentValidation, handleValidationErrors, async (req, res) => {
    const data = await readData();
    if (!data || !data.faq) {
        return res.status(500).json({ success: false, error: 'Failed to read FAQ data' });
    }
    
    data.faq.items.push(req.body);
    
    const success = await writeData(data);
    if (success) {
        broadcastContentUpdate('faq', data.faq);
        res.json({ success: true, data: data.faq });
    } else {
        res.status(500).json({ success: false, error: 'Failed to add FAQ item' });
    }
});

// Update FAQ item
app.put('/api/content/faq/items/:index', requireAuth, contentValidation, handleValidationErrors, async (req, res) => {
    const data = await readData();
    const index = parseInt(req.params.index);
    
    if (!data || !data.faq || !data.faq.items[index]) {
        return res.status(404).json({ success: false, error: 'FAQ item not found' });
    }
    
    // Validate required fields
    if (!req.body.question || !req.body.answer) {
        return res.status(400).json({ success: false, error: 'Question and answer are required' });
    }
    
    data.faq.items[index] = {
        question: req.body.question,
        answer: req.body.answer
    };
    
    const success = await writeData(data);
    if (success) {
        broadcastContentUpdate('faq', data.faq);
        res.json({ success: true, data: data.faq });
    } else {
        res.status(500).json({ success: false, error: 'Failed to update FAQ item' });
    }
});

// Delete FAQ item
app.delete('/api/content/faq/items/:index', requireAuth, async (req, res) => {
    const data = await readData();
    const index = parseInt(req.params.index);
    
    if (!data || !data.faq || !data.faq.items[index]) {
        return res.status(404).json({ success: false, error: 'FAQ item not found' });
    }
    
    data.faq.items.splice(index, 1);
    
    const success = await writeData(data);
    if (success) {
        broadcastContentUpdate('faq', data.faq);
        res.json({ success: true, data: data.faq });
    } else {
        res.status(500).json({ success: false, error: 'Failed to delete FAQ item' });
    }
});

// Add feature card
app.post('/api/content/features/cards', requireAuth, contentValidation, handleValidationErrors, async (req, res) => {
    const data = await readData();
    if (!data || !data.features) {
        return res.status(500).json({ success: false, error: 'Failed to read features data' });
    }
    
    data.features.cards.push(req.body);
    
    const success = await writeData(data);
    if (success) {
        broadcastContentUpdate('features', data.features);
        res.json({ success: true, data: data.features });
    } else {
        res.status(500).json({ success: false, error: 'Failed to add feature card' });
    }
});

// Delete feature card
app.delete('/api/content/features/cards/:index', requireAuth, async (req, res) => {
    const data = await readData();
    const index = parseInt(req.params.index);
    
    if (!data || !data.features || !data.features.cards[index]) {
        return res.status(404).json({ success: false, error: 'Feature card not found' });
    }
    
    data.features.cards.splice(index, 1);
    
    const success = await writeData(data);
    if (success) {
        broadcastContentUpdate('features', data.features);
        res.json({ success: true, data: data.features });
    } else {
        res.status(500).json({ success: false, error: 'Failed to delete feature card' });
    }
});

// Automated backup scheduling
// Create backup every day at 2 AM
cron.schedule('0 2 * * *', async () => {
    try {
        console.log('Running scheduled backup...');
        await createBackup();
        console.log('Scheduled backup completed successfully');
    } catch (error) {
        console.error('Scheduled backup failed:', error);
    }
});

// Create backup every 6 hours during business days
cron.schedule('0 */6 * * 1-6', async () => {
    try {
        console.log('Running frequent backup...');
        await createBackup();
        console.log('Frequent backup completed successfully');
    } catch (error) {
        console.error('Frequent backup failed:', error);
    }
});

// Serve main site
app.get('/', (req, res) => {
    trackPageView(req, 'home');
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Track other page views
app.get('/admin', requireAuth, (req, res) => {
    trackPageView(req, 'admin');
    res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get('/login', (req, res) => {
    trackPageView(req, 'login');
    res.sendFile(path.join(__dirname, 'login.html'));
});

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'API is running',
        timestamp: new Date().toISOString()
    });
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({
        success: false,
        message: 'Something went wrong!'
    });
});

// 404 handler
app.use('*', (req, res) => {
    res.status(404).json({
        success: false,
        message: 'Endpoint not found'
    });
});

// WebSocket setup for real-time updates
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

wss.on('connection', (ws) => {
    console.log('New WebSocket connection established');
    wsConnections.push(ws);
    
    ws.on('close', () => {
        console.log('WebSocket connection closed');
        wsConnections = wsConnections.filter(conn => conn !== ws);
    });
    
    ws.on('error', (error) => {
        console.error('WebSocket error:', error);
        wsConnections = wsConnections.filter(conn => conn !== ws);
    });
});

// Start server
server.listen(PORT, async () => {
    console.log(`🚀 Sai Krupa Dental Care API Server running on port ${PORT}`);
    console.log(`📋 API Documentation: http://localhost:${PORT}/api/health`);
    console.log(`🦷 Services: http://localhost:${PORT}/api/services`);
    console.log(`📅 Appointments: http://localhost:${PORT}/api/appointments`);
    console.log(`❓ FAQ: http://localhost:${PORT}/api/faq`);
    console.log(`🏥 Clinic Info: http://localhost:${PORT}/api/clinic-info`);
    console.log(`🎛️ Admin Panel: http://localhost:${PORT}/admin`);
    console.log(`🌐 Main Site: http://localhost:${PORT}/`);
    console.log(`📡 WebSocket enabled for real-time updates`);
    console.log(`📸 Photo Upload: http://localhost:${PORT}/api/photos`);
    console.log(`📊 Analytics Dashboard: http://localhost:${PORT}/api/analytics`);
    console.log(`💾 Backup System: http://localhost:${PORT}/api/backup`);
    
    // Initialize lifetime appointments counter
    await initializeLifetimeCounter();
    
    // Create initial backup on startup
    try {
        await createBackup();
        console.log('✅ Initial backup created successfully');
    } catch (error) {
        console.error('❌ Failed to create initial backup:', error.message);
    }
    
    console.log('🔄 Automated backups scheduled (daily at 2 AM and every 6 hours on weekdays)');
});

module.exports = app;