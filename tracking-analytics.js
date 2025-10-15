/**
 * Enhanced Tracking and Analytics Module
 * Provides comprehensive monitoring and analytics for the appointment system
 * Cross-browser compatible with fallbacks for older browsers
 */

class TrackingAnalytics {
    constructor() {
        // Initialize with fallback values first
        this.events = [];
        this.pageViews = [];
        this.interactions = [];
        this.errors = [];
        this.performance = {};
        this.isInitialized = false;
        this.browserInfo = {};
        
        // Wait for browser compatibility layer to be ready
        this.waitForCompatibility(() => {
            this.browserInfo = window.browserInfo || {};
            this.sessionId = this.generateSessionId();
            this.userId = this.getUserId();
            this.startTime = window.browserInfo ? window.browserInfo.utils.now() : Date.now();
            
            this.init();
        });
    }
    
    waitForCompatibility(callback) {
        if (window.browserInfo) {
            callback();
        } else {
            setTimeout(() => this.waitForCompatibility(callback), 100);
        }
    }

    /**
     * Initialize tracking system
     */
    init() {
        this.isInitialized = true;
        this.trackPageView();
        this.setupEventListeners();
        this.startPerformanceMonitoring();
        this.setupErrorTracking();
        this.setupUnloadTracking();
        
        // Log initialization with browser info
        this.log('TrackingAnalytics initialized', {
            sessionId: this.sessionId,
            browser: this.getBrowserInfo(),
            features: this.browserInfo.features || {}
        });
    }
    
    log(message, data) {
        if (console && console.log) {
            console.log('[TrackingAnalytics]', message, data || '');
        }
    }
    
    trackPageView() {
        const pageView = {
            url: window.location.href,
            title: document.title,
            timestamp: new Date().toISOString(),
            loadTime: this.browserInfo.utils ? this.browserInfo.utils.now() : Date.now(),
            referrer: document.referrer
        };
        
        this.pageViews.push(pageView);
        this.sendTrackingData('page_view', pageView);
    }
    
    setupErrorTracking() {
        const utils = this.browserInfo.utils;
        
        if (utils && utils.addEvent) {
            utils.addEvent(window, 'error', (e) => {
                this.trackError({
                    message: e.message,
                    filename: e.filename,
                    lineno: e.lineno,
                    colno: e.colno,
                    timestamp: new Date().toISOString()
                });
            });
            
            utils.addEvent(window, 'unhandledrejection', (e) => {
                this.trackError({
                    message: 'Unhandled Promise Rejection: ' + e.reason,
                    timestamp: new Date().toISOString()
                });
            });
        }
    }
    
    setupUnloadTracking() {
        const utils = this.browserInfo.utils;
        
        if (utils && utils.addEvent) {
            utils.addEvent(window, 'beforeunload', () => {
                this.endSession();
            });
        } else {
            window.addEventListener('beforeunload', () => {
                this.endSession();
            });
        }
    }
    
    trackFormInteraction(event, type) {
        const element = event.target;
        this.trackInteraction('form_interaction', {
            type,
            elementType: element.type,
            elementName: element.name,
            elementId: element.id,
            timestamp: new Date().toISOString()
        });
    }
    
    trackButtonClick(event) {
        const button = event.target;
        this.trackInteraction('button_click', {
            buttonText: button.textContent?.substring(0, 50),
            buttonType: button.type,
            buttonId: button.id,
            buttonClass: button.className,
            timestamp: new Date().toISOString()
        });
    }
    
    trackLinkClick(event) {
        const link = event.target;
        this.trackInteraction('link_click', {
            href: link.href,
            linkText: link.textContent?.substring(0, 50),
            linkId: link.id,
            linkClass: link.className,
            timestamp: new Date().toISOString()
        });
    }
    
    getBrowserInfo() {
        if (this.browserInfo.detector) {
            return {
                name: this.browserInfo.isChrome ? 'Chrome' :
                      this.browserInfo.isFirefox ? 'Firefox' :
                      this.browserInfo.isSafari ? 'Safari' :
                      this.browserInfo.isEdge ? 'Edge' :
                      this.browserInfo.isIE ? 'Internet Explorer' : 'Unknown',
                version: this.browserInfo.version,
                isMobile: this.browserInfo.isMobile
            };
        }
        return { name: 'Unknown', version: 'Unknown', isMobile: false };
    }

    /**
     * Generate unique session ID
     */
    generateSessionId() {
        // Safely access browser utilities with fallbacks
        const utils = (this.browserInfo && this.browserInfo.utils) || null;
        const storage = utils ? 
                       utils.getSessionStorage() : 
                       (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
        
        let sessionId = storage ? storage.getItem('tracking_session_id') : null;
        
        if (!sessionId) {
            // Generate a unique session ID
            sessionId = 'session_' + this.generateUniqueId();
            if (storage) {
                try {
                    storage.setItem('tracking_session_id', sessionId);
                } catch (e) {
                    // Storage might be disabled
                    console.warn('Could not save session ID to storage:', e);
                }
            }
        }
        
        return sessionId;
    }

    /**
     * Get or create user ID
     */
    getUserId() {
        // Safely access browser utilities with fallbacks
        const utils = (this.browserInfo && this.browserInfo.utils) || null;
        const storage = utils ? 
                       utils.getLocalStorage() : 
                       (typeof localStorage !== 'undefined' ? localStorage : null);
        
        let userId = storage ? storage.getItem('tracking_user_id') : null;
        
        if (!userId) {
            // Generate a unique user ID
            userId = 'user_' + this.generateUniqueId();
            if (storage) {
                try {
                    storage.setItem('tracking_user_id', userId);
                } catch (e) {
                    // Storage might be disabled
                    console.warn('Could not save user ID to storage:', e);
                }
            }
        }
        
        return userId;
    }
    
    generateUniqueId() {
        // Cross-browser compatible unique ID generation with fallbacks
        const utils = (this.browserInfo && this.browserInfo.utils) || null;
        const timestamp = utils && utils.now ? 
                         utils.now() : 
                         Date.now();
        const random = Math.random().toString(36).substr(2, 9);
        return timestamp.toString(36) + random;
    }

    /**
     * Track page load and view
     */
    trackPageLoad() {
        const pageView = {
            url: window.location.href,
            title: document.title,
            timestamp: new Date().toISOString(),
            loadTime: performance.now(),
            referrer: document.referrer
        };
        
        this.pageViews.push(pageView);
        this.sendTrackingData('page_view', pageView);
    }

    /**
     * Setup event listeners for user interactions
     */
    setupEventListeners() {
        const utils = this.browserInfo.utils || window.browserInfo?.utils;
        
        // Form interactions
        const forms = document.querySelectorAll('form');
        forms.forEach(form => {
            if (utils && utils.addEvent) {
                utils.addEvent(form, 'submit', (e) => this.trackFormSubmission(e));
                utils.addEvent(form, 'focus', (e) => this.trackFormInteraction(e, 'focus'), true);
                utils.addEvent(form, 'blur', (e) => this.trackFormInteraction(e, 'blur'), true);
            } else {
                // Fallback for older browsers
                form.addEventListener('submit', (e) => this.trackFormSubmission(e));
                form.addEventListener('focus', (e) => this.trackFormInteraction(e, 'focus'), true);
                form.addEventListener('blur', (e) => this.trackFormInteraction(e, 'blur'), true);
            }
        });
        
        // Button clicks
        const buttons = document.querySelectorAll('button, input[type="button"], input[type="submit"]');
        buttons.forEach(button => {
            if (utils && utils.addEvent) {
                utils.addEvent(button, 'click', (e) => this.trackButtonClick(e));
            } else {
                button.addEventListener('click', (e) => this.trackButtonClick(e));
            }
        });
        
        // Link clicks
        const links = document.querySelectorAll('a');
        links.forEach(link => {
            if (utils && utils.addEvent) {
                utils.addEvent(link, 'click', (e) => this.trackLinkClick(e));
            } else {
                link.addEventListener('click', (e) => this.trackLinkClick(e));
            }
        });

        // Track clicks
        document.addEventListener('click', (e) => {
            this.trackInteraction('click', {
                element: e.target.tagName,
                className: e.target.className,
                id: e.target.id,
                text: e.target.textContent?.substring(0, 100),
                timestamp: new Date().toISOString()
            });
        });

        // Track scroll events (throttled)
        let scrollTimeout;
        document.addEventListener('scroll', () => {
            clearTimeout(scrollTimeout);
            scrollTimeout = setTimeout(() => {
                this.trackInteraction('scroll', {
                    scrollY: window.scrollY,
                    scrollPercent: Math.round((window.scrollY / (document.body.scrollHeight - window.innerHeight)) * 100),
                    timestamp: new Date().toISOString()
                });
            }, 250);
        });

        // Track page visibility changes
        document.addEventListener('visibilitychange', () => {
            this.trackInteraction('visibility_change', {
                hidden: document.hidden,
                timestamp: new Date().toISOString()
            });
        });

        // Track errors
        window.addEventListener('error', (e) => {
            this.trackError({
                message: e.message,
                filename: e.filename,
                lineno: e.lineno,
                colno: e.colno,
                timestamp: new Date().toISOString()
            });
        });

        // Track unhandled promise rejections
        window.addEventListener('unhandledrejection', (e) => {
            this.trackError({
                message: 'Unhandled Promise Rejection: ' + e.reason,
                timestamp: new Date().toISOString()
            });
        });
    }

    /**
     * Track user interactions
     */
    trackInteraction(type, data) {
        const interaction = {
            type,
            sessionId: this.sessionId,
            userId: this.userId,
            ...data
        };
        
        this.interactions.push(interaction);
        
        // Send high-priority interactions immediately
        if (['click', 'form_submit'].includes(type)) {
            this.sendTrackingData('interaction', interaction);
        }
    }

    /**
     * Track form submissions
     */
    trackFormSubmission(event) {
        const form = event.target;
        const formData = new FormData(form);
        const formFields = {};
        
        // Collect form field names (not values for privacy)
        for (let [key] of formData.entries()) {
            formFields[key] = 'field_present';
        }
        
        this.trackInteraction('form_submit', {
            formId: form.id,
            formAction: form.action,
            formMethod: form.method,
            fieldCount: Object.keys(formFields).length,
            fields: formFields,
            timestamp: new Date().toISOString()
        });
    }

    /**
     * Track browser and device information
     */
    trackBrowserInfo() {
        const browserInfo = {
            userAgent: navigator.userAgent,
            language: navigator.language,
            platform: navigator.platform,
            cookieEnabled: navigator.cookieEnabled,
            onLine: navigator.onLine,
            screenWidth: screen.width,
            screenHeight: screen.height,
            windowWidth: window.innerWidth,
            windowHeight: window.innerHeight,
            colorDepth: screen.colorDepth,
            pixelDepth: screen.pixelDepth,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            timestamp: new Date().toISOString()
        };
        
        this.sendTrackingData('browser_info', browserInfo);
    }

    /**
     * Start performance monitoring
     */
    startPerformanceMonitoring() {
        // Track page load performance
        window.addEventListener('load', () => {
            setTimeout(() => {
                const perfData = performance.getEntriesByType('navigation')[0];
                if (perfData) {
                    this.performance.pageLoad = {
                        domContentLoaded: perfData.domContentLoadedEventEnd - perfData.domContentLoadedEventStart,
                        loadComplete: perfData.loadEventEnd - perfData.loadEventStart,
                        totalTime: perfData.loadEventEnd - perfData.fetchStart,
                        timestamp: new Date().toISOString()
                    };
                    
                    this.sendTrackingData('performance', this.performance.pageLoad);
                }
            }, 0);
        });
    }

    /**
     * Track errors
     */
    trackError(errorData) {
        this.errors.push(errorData);
        this.sendTrackingData('error', errorData);
    }

    /**
     * Track appointment-specific events
     */
    trackAppointment(action, data) {
        const appointmentEvent = {
            action, // 'book', 'check_status', 'update', etc.
            sessionId: this.sessionId,
            userId: this.userId,
            timestamp: new Date().toISOString(),
            ...data
        };
        
        this.sendTrackingData('appointment', appointmentEvent);
    }

    /**
     * Send tracking data to server
     */
    sendTrackingData(eventType, data) {
        if (!this.isInitialized) return;
        
        const trackingData = {
            eventType,
            sessionId: this.sessionId,
            userId: this.userId,
            timestamp: new Date().toISOString(),
            url: window.location.href,
            userAgent: navigator.userAgent,
            browserInfo: this.getBrowserInfo(),
            ...data
        };
        
        // Use cross-browser compatible method to send data
        this.sendDataWithFallback('/api/tracking', trackingData);
    }
    
    sendDataWithFallback(url, data) {
        const utils = this.browserInfo.utils;
        
        // Try sendBeacon first (most reliable for page unload)
        if (utils && utils.isSupported('sendBeacon')) {
            try {
                const success = navigator.sendBeacon(url, JSON.stringify(data));
                if (success) return;
            } catch (e) {
                this.log('sendBeacon failed:', e);
            }
        }
        
        // Try fetch with keepalive
        if (utils && utils.isSupported('fetch')) {
            try {
                fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data),
                    keepalive: true
                }).catch(e => this.log('Fetch failed:', e));
                return;
            } catch (e) {
                this.log('Fetch failed:', e);
            }
        }
        
        // Fallback to XMLHttpRequest
        try {
            const xhr = utils ? utils.createXHR() : new XMLHttpRequest();
            xhr.open('POST', url, true);
            xhr.setRequestHeader('Content-Type', 'application/json');
            xhr.send(JSON.stringify(data));
        } catch (e) {
            this.log('XMLHttpRequest failed:', e);
        }
    }

    /**
     * Get session summary
     */
    getSessionSummary() {
        return {
            sessionId: this.sessionId,
            userId: this.userId,
            duration: Date.now() - this.startTime,
            pageViews: this.pageViews.length,
            interactions: this.interactions.length,
            errors: this.errors.length,
            performance: this.performance
        };
    }

    /**
     * End session and send final data
     */
    endSession() {
        const sessionSummary = this.getSessionSummary();
        this.sendTrackingData('session_end', sessionSummary);
    }
}

// Initialize tracking when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        window.trackingAnalytics = new TrackingAnalytics();
    });
} else {
    window.trackingAnalytics = new TrackingAnalytics();
}

// Send session end data when page unloads
window.addEventListener('beforeunload', () => {
    if (window.trackingAnalytics) {
        window.trackingAnalytics.endSession();
    }
});

// Export for module use
if (typeof module !== 'undefined' && module.exports) {
    module.exports = TrackingAnalytics;
}