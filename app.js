/**
 * College Live Bus Tracker - Core Logic
 * Handles Firebase Realtime Database, Leaflet.js (OSM), and Geolocation
 */

// --- FIREBASE CONFIGURATION ---
// Replace with your real Firebase config from Firebase Console
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getDatabase, ref, set, onValue, update } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// Your web app's Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyBe-KSuBnfXKM-Ynp1rT4QYQu9V0R7nrAI",
    authDomain: "fresh-track-60c4b.firebaseapp.com",
    databaseURL: "https://fresh-track-60c4b-default-rtdb.asia-southeast1.firebasedatabase.app", // Updated to correct regional URL
    projectId: "fresh-track-60c4b",
    storageBucket: "fresh-track-60c4b.firebasestorage.app",
    messagingSenderId: "495389251464",
    appId: "1:495389251464:web:fc267358f630fd44df8c3d",
    measurementId: "G-P2LDQR7VLL"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// --- GLOBAL VARIABLES ---
let map;
let marker;
let watchId = null;
let userPos = null;
let busUnsubscribe = null; // Store unsubscribe function
const isDriverPage = document.getElementById('toggleTracking') !== null;
const busMarkers = {}; // Store markers if tracking multiple on one map (optional expansion)

// --- BUS STOPS / BOARDING STAGES ---
const boardingStages = [
    { name: "Starting Point (Allen Solley)", lat: 16.059449, lng: 79.740296 },
    { name: "Vennala Super Market", lat: 16.058452, lng: 79.739846 },
    { name: "Vellaturu Turning", lat: 16.056895, lng: 79.739399 },
    { name: "Bus Stand", lat: 16.055161, lng: 79.739751 },
    { name: "Stupam", lat: 16.049993, lng: 79.740464 },
    { name: "Suresh Mahal Road", lat: 16.052465, lng: 79.744292 },
    { name: "Sai Baba Temple", lat: 16.055659, lng: 79.747407 },
    { name: "Jio Petrol Bunk", lat: 16.056891, lng: 79.749899 },
    { name: "Loyala School", lat: 16.061884, lng: 79.755950 },
    { name: "Church Vittamrajupalli", lat: 16.069664, lng: 79.765098 },
    { name: "Center Vittamrajupalli", lat: 16.071688, lng: 79.767126 },
    { name: "Balaji Estate", lat: 16.078269, lng: 79.773760 },
    { name: "Kanamarlapudi", lat: 16.094645, lng: 79.798408 },
    { name: "Savyalapuram", lat: 16.103635, lng: 79.814583 }
];

let lastStopIndex = -1;

// --- COMMON FUNCTIONS ---

/**
 * Calculate distance between two points in km (Haversine Formula)
 */
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Radius of the earth in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

// --- STUDENT MODULE LOGIC ---

if (!isDriverPage && document.getElementById('map')) {
    initStudentMap();
}

function initStudentMap() {
    console.log("Initializing Student Map...");
    // Initial map centered at a default college location
    const defaultCenter = [12.9716, 77.5946]; 
    
    try {
        map = L.map('map').setView(defaultCenter, 15);

        // Add OpenStreetMap Tiles
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap'
        }).addTo(map);

        // Custom Bus Icon
        const busIcon = L.icon({
            iconUrl: 'https://cdn-icons-png.flaticon.com/512/3448/3448339.png',
            iconSize: [40, 40],
            iconAnchor: [20, 20],
            popupAnchor: [0, -20],
            className: 'bus-marker-icon'
        });

        // Initial Marker
        marker = L.marker(defaultCenter, { icon: busIcon }).addTo(map);
        marker.bindPopup("<b>Bus Tracking</b><br>Waiting for data...").openPopup();

        // Add Boarding Stages (Bus Stops) to the Map
        boardingStages.forEach(stop => {
            L.circle([stop.lat, stop.lng], {
                color: '#6366f1',
                fillColor: '#818cf8',
                fillOpacity: 0.5,
                radius: 30
            }).addTo(map).bindPopup(`<b>Boarding Stage:</b> ${stop.name}`);
        });

        console.log("Map, Marker, and Stops initialized successfully.");
    } catch (e) {
        console.error("Error initializing map:", e);
    }

    // Get User's Current Location to calculate distance
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                userPos = {
                    lat: position.coords.latitude,
                    lng: position.coords.longitude
                };
                // Optional: Add user marker
                L.circle([userPos.lat, userPos.lng], { radius: 20, color: 'blue' }).addTo(map).bindPopup("You are here");
            },
            () => console.warn("User denied location access.")
        );
    }

    // Listen for Bus Selection Changes
    const busSelect = document.getElementById('busSelect');
    busSelect.addEventListener('change', () => {
        const busId = busSelect.value;
        trackBus(busId);
    });

    // Start tracking default bus
    trackBus(busSelect.value);
}

function trackBus(busId) {
    console.log(`Attempting to track: ${busId}`);
    // Unsubscribe from previous bus if any
    if (busUnsubscribe) {
        busUnsubscribe();
    }

    const busRef = ref(db, `buses/${busId}`);

    busUnsubscribe = onValue(busRef, (snapshot) => {
        const data = snapshot.val();
        console.log(`Realtime data for ${busId}:`, data);
        if (data) {
            updateUI(data, busId);
        } else {
            console.warn(`No data found for ${busId}. Is the driver online?`);
            document.getElementById('busStatus').innerText = "Offline";
            document.getElementById('busStatus').className = "info-value";
        }
    }, (error) => {
        console.error("Firebase subscription error:", error);
    });
}

function updateUI(data, busId) {
    try {
        const { lat, lng, speed, timestamp, status } = data;
        const newLatLng = [parseFloat(lat), parseFloat(lng)];

        // Update Marker Position (Smooth transition handled via CSS)
        marker.setLatLng(newLatLng);
        
        // Auto-pan map to follow bus
        map.panTo(newLatLng);

        // Apply different hue based on busId for multi-bus distinction
        const hueMap = { 'bus1': 150, 'bus2': 280, 'bus3': 60 }; // Distinguishable colors
        const hue = hueMap[busId] || 0;
        const markerElement = marker.getElement();
        if (markerElement) {
            markerElement.style.filter = `hue-rotate(${hue}deg) drop-shadow(0 2px 4px rgba(0,0,0,0.3))`;
        }

        // Metro-style Transit Logic
        let nearestStop = null;
        let minStopDist = Infinity;
        let currentIndex = -1;

        boardingStages.forEach((stop, index) => {
            const d = calculateDistance(lat, lng, stop.lat, stop.lng);
            if (d < minStopDist) {
                minStopDist = d;
                nearestStop = stop;
                currentIndex = index;
            }

            // Arrival alert for ANY stop
            if (d <= 0.1) {
                showArrivalAlert(`Bus has reached ${stop.name.toUpperCase()}!`);
            }
        });

        // Update Transit Status
        const nextStop = boardingStages[currentIndex + 1] || { name: "End of Route" };
        const lastStop = boardingStages[currentIndex] || { name: "Starting" };
        
        const transitInfo = `
            <div style="font-size: 0.9rem; margin-top: 10px; border-top: 1px solid #eee; padding-top: 5px;">
                <p>⏮️ <b>Last Crossed:</b> ${lastStop.name}</p>
                <p>⏭️ <b>Next Stop:</b> ${nextStop.name}</p>
            </div>
        `;

        // Update Marker Popup with Transit Info
        marker.setPopupContent(`
            <div style="font-family: 'Inter', sans-serif;">
                <b style="color: var(--primary-color);">${busId.toUpperCase()}</b><br>
                Status: <strong>${status || 'Active'}</strong><br>
                <small>Updated: ${new Date(timestamp).toLocaleTimeString()}</small>
                ${transitInfo}
            </div>
        `);

        // Update Info Cards
        document.getElementById('busStatus').innerText = status || (speed > 0.5 ? "Moving" : "Stopped");
        document.getElementById('busStatus').className = "info-value"; // Ensure class is correct
        document.getElementById('busSpeed').innerText = `${Math.round(speed || 0)} km/h`;
        
        const date = new Date(timestamp);
        document.getElementById('lastUpdated').innerText = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

        // Calculate Distance between User and Bus
        if (userPos) {
            const dist = calculateDistance(userPos.lat, userPos.lng, lat, lng);
            const distText = dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(2)} km`;
            document.getElementById('userDistance').innerText = distText;

            // Personal Notification logic: 100 meters (0.1 km)
            if (dist <= 0.1) { 
                showArrivalAlert(`THE BUS IS HERE! Get ready to board. (Current distance: ${Math.round(dist * 1000)}m)`);
            } else if (dist < 0.5) {
                showNotification(`Bus is approaching YOU... (${distText} away)`);
            }
        }
    } catch (e) {
        console.error("Error updating UI:", e);
    }
}

function showNotification(msg) {
    const area = document.getElementById('notificationArea');
    area.innerHTML = `<div class="card" style="background: #eff6ff; border-left: 4px solid var(--primary-color); padding: 1rem; margin-top: 1rem;">
        <strong>🔔 Info:</strong> ${msg}
    </div>`;
}

function showArrivalAlert(msg) {
    const area = document.getElementById('notificationArea');
    area.innerHTML = `<div class="card pulse" style="background: #fdf2f2; border: 2px solid var(--danger); color: var(--danger); padding: 1rem; margin-top: 1rem;">
        <h3 style="margin:0">🚨 URGENT: ARRIVING NOW</h3>
        <p style="margin: 5px 0 0 0; font-weight: 700;">${msg}</p>
    </div>`;
    
    // Optional: Browser notification or sound could be triggered here
}

// --- DRIVER MODULE LOGIC ---

if (isDriverPage) {
    const toggleBtn = document.getElementById('toggleTracking');
    const statusBadge = document.getElementById('driverStatusBadge');
    const busSelect = document.getElementById('driverBusSelect');
    const busPasswordInput = document.getElementById('driverBusPassword');

    // Client-side bus passwords. Update these values for your drivers.
    const busPasswords = {
        bus1: "routeA@123",
        bus2: "routeB@123",
        bus3: "routeC@123"
    };

    toggleBtn.addEventListener('click', () => {
        if (watchId === null) {
            startTracking();
        } else {
            stopTracking();
        }
    });

    busSelect.addEventListener('change', () => {
        hideError();
    });

    function startTracking() {
        if (!navigator.geolocation) {
            showError("Geolocation is not supported by your browser.");
            return;
        }

        const busId = busSelect.value;
        const expectedPassword = busPasswords[busId];
        const enteredPassword = (busPasswordInput.value || '').trim();

        if (!expectedPassword) {
            showError("No password is set for this bus. Please contact admin.");
            return;
        }

        if (enteredPassword !== expectedPassword) {
            showError("Incorrect password for selected bus.");
            return;
        }

        hideError();

        toggleBtn.innerText = "Stop Sharing Location";
        toggleBtn.classList.replace('btn-primary', 'btn-danger');
        statusBadge.innerHTML = '<span class="dot">●</span> Online';
        statusBadge.className = 'status-badge status-online';
        busSelect.disabled = true;
        busPasswordInput.disabled = true;

        watchId = navigator.geolocation.watchPosition(
            (position) => {
                const { latitude, longitude, speed } = position.coords;

                // Update Local UI
                document.getElementById('latDisplay').innerText = latitude.toFixed(6);
                document.getElementById('lngDisplay').innerText = longitude.toFixed(6);

                // Update Firebase
                update(ref(db, `buses/${busId}`), {
                    lat: latitude,
                    lng: longitude,
                    speed: speed || 0,
                    timestamp: Date.now(),
                    status: (speed > 0.5) ? "Moving" : "Stopped"
                });
            },
            (err) => {
                showError(`Error: ${err.message}`);
                stopTracking();
            },
            {
                enableHighAccuracy: true,
                timeout: 5000,
                maximumAge: 0
            }
        );
    }

    function stopTracking() {
        if (watchId !== null) {
            navigator.geolocation.clearWatch(watchId);
            watchId = null;
        }

        toggleBtn.innerText = "Start Sharing Location";
        toggleBtn.classList.replace('btn-danger', 'btn-primary');
        statusBadge.innerHTML = '<span class="dot">●</span> Offline';
        statusBadge.className = 'status-badge status-offline';
        busSelect.disabled = false;
        busPasswordInput.disabled = false;
        busPasswordInput.value = '';
    }

    function showError(msg) {
        const errEl = document.getElementById('trackingError');
        errEl.innerText = msg;
        errEl.style.display = 'block';
    }

    function hideError() {
        const errEl = document.getElementById('trackingError');
        errEl.innerText = '';
        errEl.style.display = 'none';
    }
}
