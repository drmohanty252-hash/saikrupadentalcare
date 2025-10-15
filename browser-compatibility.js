/**
 * Browser Compatibility Module
 * Ensures tracking functionality works across all browsers and devices
 * Provides polyfills and fallbacks for older browsers
 */

(function() {
    'use strict';

    // Browser detection
    const BrowserDetector = {
        isIE: function() {
            return navigator.userAgent.indexOf('MSIE') !== -1 || navigator.userAgent.indexOf('Trident/') !== -1;
        },
        
        isEdge: function() {
            return navigator.userAgent.indexOf('Edge') !== -1;
        },
        
        isChrome: function() {
            return navigator.userAgent.indexOf('Chrome') !== -1 && !this.isEdge();
        },
        
        isFirefox: function() {
            return navigator.userAgent.indexOf('Firefox') !== -1;
        },
        
        isSafari: function() {
            return navigator.userAgent.indexOf('Safari') !== -1 && !this.isChrome() && !this.isEdge();
        },
        
        isMobile: function() {
            return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        },
        
        getVersion: function() {
            const userAgent = navigator.userAgent;
            let version = 'Unknown';
            
            if (this.isChrome()) {
                const match = userAgent.match(/Chrome\/(\d+)/);
                version = match ? match[1] : 'Unknown';
            } else if (this.isFirefox()) {
                const match = userAgent.match(/Firefox\/(\d+)/);
                version = match ? match[1] : 'Unknown';
            } else if (this.isSafari()) {
                const match = userAgent.match(/Version\/(\d+)/);
                version = match ? match[1] : 'Unknown';
            } else if (this.isEdge()) {
                const match = userAgent.match(/Edge\/(\d+)/);
                version = match ? match[1] : 'Unknown';
            } else if (this.isIE()) {
                const match = userAgent.match(/(?:MSIE |Trident\/.*; rv:)(\d+)/);
                version = match ? match[1] : 'Unknown';
            }
            
            return version;
        }
    };

    // Polyfills for older browsers
    const Polyfills = {
        // Object.assign polyfill for IE
        objectAssign: function() {
            if (typeof Object.assign !== 'function') {
                Object.assign = function(target) {
                    if (target == null) {
                        throw new TypeError('Cannot convert undefined or null to object');
                    }
                    
                    const to = Object(target);
                    
                    for (let index = 1; index < arguments.length; index++) {
                        const nextSource = arguments[index];
                        
                        if (nextSource != null) {
                            for (const nextKey in nextSource) {
                                if (Object.prototype.hasOwnProperty.call(nextSource, nextKey)) {
                                    to[nextKey] = nextSource[nextKey];
                                }
                            }
                        }
                    }
                    return to;
                };
            }
        },
        
        // Promise polyfill for IE
        promise: function() {
            if (typeof Promise === 'undefined') {
                // Simple Promise polyfill
                window.Promise = function(executor) {
                    const self = this;
                    self.state = 'pending';
                    self.value = undefined;
                    self.handlers = [];
                    
                    function resolve(result) {
                        if (self.state === 'pending') {
                            self.state = 'fulfilled';
                            self.value = result;
                            self.handlers.forEach(handle);
                            self.handlers = null;
                        }
                    }
                    
                    function reject(error) {
                        if (self.state === 'pending') {
                            self.state = 'rejected';
                            self.value = error;
                            self.handlers.forEach(handle);
                            self.handlers = null;
                        }
                    }
                    
                    function handle(handler) {
                        if (self.state === 'pending') {
                            self.handlers.push(handler);
                        } else {
                            if (self.state === 'fulfilled' && typeof handler.onFulfilled === 'function') {
                                handler.onFulfilled(self.value);
                            }
                            if (self.state === 'rejected' && typeof handler.onRejected === 'function') {
                                handler.onRejected(self.value);
                            }
                        }
                    }
                    
                    this.then = function(onFulfilled, onRejected) {
                        return new Promise(function(resolve, reject) {
                            handle({
                                onFulfilled: function(result) {
                                    try {
                                        resolve(onFulfilled ? onFulfilled(result) : result);
                                    } catch (ex) {
                                        reject(ex);
                                    }
                                },
                                onRejected: function(error) {
                                    try {
                                        resolve(onRejected ? onRejected(error) : error);
                                    } catch (ex) {
                                        reject(ex);
                                    }
                                }
                            });
                        });
                    };
                    
                    executor(resolve, reject);
                };
            }
        },
        
        // Fetch polyfill for IE
        fetch: function() {
            if (typeof fetch === 'undefined') {
                window.fetch = function(url, options) {
                    return new Promise(function(resolve, reject) {
                        const xhr = new XMLHttpRequest();
                        const method = (options && options.method) || 'GET';
                        const headers = (options && options.headers) || {};
                        const body = (options && options.body) || null;
                        
                        xhr.open(method, url, true);
                        
                        // Set headers
                        for (const key in headers) {
                            if (headers.hasOwnProperty(key)) {
                                xhr.setRequestHeader(key, headers[key]);
                            }
                        }
                        
                        xhr.onreadystatechange = function() {
                            if (xhr.readyState === 4) {
                                const response = {
                                    ok: xhr.status >= 200 && xhr.status < 300,
                                    status: xhr.status,
                                    statusText: xhr.statusText,
                                    json: function() {
                                        return Promise.resolve(JSON.parse(xhr.responseText));
                                    },
                                    text: function() {
                                        return Promise.resolve(xhr.responseText);
                                    }
                                };
                                
                                if (response.ok) {
                                    resolve(response);
                                } else {
                                    reject(new Error('Network response was not ok'));
                                }
                            }
                        };
                        
                        xhr.onerror = function() {
                            reject(new Error('Network error'));
                        };
                        
                        xhr.send(body);
                    });
                };
            }
        },
        
        // addEventListener polyfill for IE8
        addEventListener: function() {
            if (!Element.prototype.addEventListener) {
                Element.prototype.addEventListener = function(type, listener) {
                    this.attachEvent('on' + type, listener);
                };
            }
        },
        
        // JSON polyfill for very old browsers
        json: function() {
            if (typeof JSON === 'undefined') {
                window.JSON = {
                    stringify: function(obj) {
                        if (obj === null) return 'null';
                        if (typeof obj === 'string') return '"' + obj + '"';
                        if (typeof obj === 'number' || typeof obj === 'boolean') return String(obj);
                        if (typeof obj === 'object') {
                            if (Array.isArray(obj)) {
                                return '[' + obj.map(function(item) { return JSON.stringify(item); }).join(',') + ']';
                            } else {
                                const pairs = [];
                                for (const key in obj) {
                                    if (obj.hasOwnProperty(key)) {
                                        pairs.push(JSON.stringify(key) + ':' + JSON.stringify(obj[key]));
                                    }
                                }
                                return '{' + pairs.join(',') + '}';
                            }
                        }
                        return 'undefined';
                    },
                    parse: function(str) {
                        return eval('(' + str + ')');
                    }
                };
            }
        }
    };

    // Cross-browser utilities
    const CrossBrowserUtils = {
        // Safe localStorage access
        getLocalStorage: function() {
            try {
                return window.localStorage;
            } catch (e) {
                // Fallback for browsers with disabled localStorage
                return {
                    getItem: function() { return null; },
                    setItem: function() {},
                    removeItem: function() {},
                    clear: function() {}
                };
            }
        },
        
        // Safe sessionStorage access
        getSessionStorage: function() {
            try {
                return window.sessionStorage;
            } catch (e) {
                return {
                    getItem: function() { return null; },
                    setItem: function() {},
                    removeItem: function() {},
                    clear: function() {}
                };
            }
        },
        
        // Cross-browser event handling
        addEvent: function(element, event, handler) {
            if (element.addEventListener) {
                element.addEventListener(event, handler, false);
            } else if (element.attachEvent) {
                element.attachEvent('on' + event, handler);
            } else {
                element['on' + event] = handler;
            }
        },
        
        // Cross-browser AJAX
        createXHR: function() {
            if (typeof XMLHttpRequest !== 'undefined') {
                return new XMLHttpRequest();
            }
            
            // IE fallbacks
            const versions = [
                'MSXML2.XMLHttp.6.0',
                'MSXML2.XMLHttp.3.0',
                'MSXML2.XMLHttp',
                'Microsoft.XMLHttp'
            ];
            
            for (let i = 0; i < versions.length; i++) {
                try {
                    return new ActiveXObject(versions[i]);
                } catch (e) {
                    // Continue to next version
                }
            }
            
            throw new Error('XMLHttpRequest not supported');
        },
        
        // Get current timestamp
        now: function() {
            return Date.now ? Date.now() : new Date().getTime();
        },
        
        // Safe console logging
        log: function(message) {
            if (typeof console !== 'undefined' && console.log) {
                console.log(message);
            }
        },
        
        // Check if feature is supported
        isSupported: function(feature) {
            switch (feature) {
                case 'localStorage':
                    try {
                        return 'localStorage' in window && window.localStorage !== null;
                    } catch (e) {
                        return false;
                    }
                case 'sessionStorage':
                    try {
                        return 'sessionStorage' in window && window.sessionStorage !== null;
                    } catch (e) {
                        return false;
                    }
                case 'websocket':
                    return 'WebSocket' in window;
                case 'sendBeacon':
                    return 'sendBeacon' in navigator;
                case 'fetch':
                    return 'fetch' in window;
                case 'promise':
                    return 'Promise' in window;
                default:
                    return false;
            }
        }
    };

    // Initialize compatibility layer
    function initCompatibility() {
        // Apply polyfills
        Polyfills.objectAssign();
        Polyfills.promise();
        Polyfills.fetch();
        Polyfills.addEventListener();
        Polyfills.json();
        
        // Set browser info on window object
        window.browserInfo = {
            detector: BrowserDetector,
            utils: CrossBrowserUtils,
            isIE: BrowserDetector.isIE(),
            isEdge: BrowserDetector.isEdge(),
            isChrome: BrowserDetector.isChrome(),
            isFirefox: BrowserDetector.isFirefox(),
            isSafari: BrowserDetector.isSafari(),
            isMobile: BrowserDetector.isMobile(),
            version: BrowserDetector.getVersion(),
            features: {
                localStorage: CrossBrowserUtils.isSupported('localStorage'),
                sessionStorage: CrossBrowserUtils.isSupported('sessionStorage'),
                websocket: CrossBrowserUtils.isSupported('websocket'),
                sendBeacon: CrossBrowserUtils.isSupported('sendBeacon'),
                fetch: CrossBrowserUtils.isSupported('fetch'),
                promise: CrossBrowserUtils.isSupported('promise')
            }
        };
        
        CrossBrowserUtils.log('Browser compatibility layer initialized');
        CrossBrowserUtils.log('Browser: ' + (BrowserDetector.isChrome() ? 'Chrome' : 
                                           BrowserDetector.isFirefox() ? 'Firefox' : 
                                           BrowserDetector.isSafari() ? 'Safari' : 
                                           BrowserDetector.isEdge() ? 'Edge' : 
                                           BrowserDetector.isIE() ? 'Internet Explorer' : 'Unknown'));
    }

    // Initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initCompatibility);
    } else {
        initCompatibility();
    }

})();