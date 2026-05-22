import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Finland Bounding Box
const BOUNDS = {
    lamin: 59.48,
    lamax: 70.09,
    lomin: 19.11,
    lomax: 31.58
};

// Map initialization
const map = L.map('map', {
    zoomControl: true,
    attributionControl: false
}).setView([64.2, 25.8], 5); // Center of Finland

// Customize zoom control default position
map.zoomControl.setPosition('bottomright');

// Add dark tile layer
L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    subdomains: 'abcd',
    maxZoom: 12,
    minZoom: 4
}).addTo(map);

// Dictionary to store active markers
const flightMarkers = {};
let activeFlightIcao = null;

// DOM Elements
const statsEl = document.querySelector('#stats p');
const fdPanel = document.getElementById('flight-details');
const fdCallsign = document.getElementById('fd-callsign');
const fdOrigin = document.getElementById('fd-origin');
const fdAltitude = document.getElementById('fd-altitude');
const fdSpeed = document.getElementById('fd-speed');

// Icons definition
const createPlaneIcon = (rotation, isActive = false) => {
    const activeClass = isActive ? 'active' : '';
    return L.divIcon({
        html: `<div class="plane-icon ${activeClass}" style="transform: rotate(${rotation}deg)"></div>`,
        className: 'custom-plane-icon',
        iconSize: [32, 32],
        iconAnchor: [16, 16] // Center of the icon
    });
};

const handleFlightClick = (flight) => {
    activeFlightIcao = flight.icao24;
    
    // Update all marker icons to reflect active state
    Object.values(flightMarkers).forEach(m => {
        if (m.flightData) {
            m.marker.setIcon(createPlaneIcon(m.flightData.true_track || 0, m.flightData.icao24 === activeFlightIcao));
            if (m.flightData.icao24 === activeFlightIcao) {
                m.marker.setZIndexOffset(1000);
            } else {
                m.marker.setZIndexOffset(0);
            }
        }
    });

    fdPanel.classList.remove('hidden');
    fdCallsign.textContent = flight.callsign ? flight.callsign.trim() : 'Unknown Flight';
    fdOrigin.textContent = flight.origin_country || 'Unknown';
    fdAltitude.textContent = flight.geo_altitude ? `${Math.round(flight.geo_altitude)} m` : 'N/A';
    fdSpeed.textContent = flight.velocity ? `${Math.round(flight.velocity * 3.6)} km/h` : 'N/A'; // Convert m/s to km/h
};

// Click map to deselect
map.on('click', () => {
    activeFlightIcao = null;
    fdPanel.classList.add('hidden');
    Object.values(flightMarkers).forEach(m => {
        if (m.flightData) {
            m.marker.setIcon(createPlaneIcon(m.flightData.true_track || 0, false));
            m.marker.setZIndexOffset(0);
        }
    });
});

const updateMarkers = (states) => {
    const currentFlightIcao24s = new Set();
    
    states.forEach(state => {
        const [
            icao24, callsign, origin_country, time_position, 
            last_contact, longitude, latitude, baro_altitude, 
            on_ground, velocity, true_track, vertical_rate, 
            sensors, geo_altitude, squawk, spi, position_source
        ] = state;
        
        if (longitude === null || latitude === null || on_ground) return; // Skip if no position or grounded
        
        // Ensure within bounds accurately (API might give slight out of bounds sometimes)
        if (latitude < BOUNDS.lamin || latitude > BOUNDS.lamax || longitude < BOUNDS.lomin || longitude > BOUNDS.lomax) return;

        currentFlightIcao24s.add(icao24);
        const flightData = { icao24, callsign, origin_country, longitude, latitude, geo_altitude, velocity, true_track };
        const isActive = icao24 === activeFlightIcao;
        
        if (flightMarkers[icao24]) {
            // Update existing marker
            const markerObj = flightMarkers[icao24];
            markerObj.flightData = flightData;
            
            // Smoothly move marker
            markerObj.marker.setLatLng([latitude, longitude]);
            // Re-render icon to update rotation and state
            markerObj.marker.setIcon(createPlaneIcon(true_track || 0, isActive));
        } else {
            // Create new marker
            const marker = L.marker([latitude, longitude], {
                icon: createPlaneIcon(true_track || 0, isActive),
                title: callsign ? callsign.trim() : 'Unknown'
            }).addTo(map);
            
            marker.on('click', (e) => {
                L.DomEvent.stopPropagation(e);
                handleFlightClick(flightData);
            });
            
            flightMarkers[icao24] = { marker, flightData };
        }
        
        // Update Side panel if this flight is currently active
        if (isActive) {
            handleFlightClick(flightData);
        }
    });
    
    // Remove markers that are no longer in the air space
    Object.keys(flightMarkers).forEach(icao24 => {
        if (!currentFlightIcao24s.has(icao24)) {
            map.removeLayer(flightMarkers[icao24].marker);
            delete flightMarkers[icao24];
            if (activeFlightIcao === icao24) {
               fdPanel.classList.add('hidden');
               activeFlightIcao = null;
            }
        }
    });
};

const fetchFlightData = async () => {
    try {
        const url = `https://opensky-network.org/api/states/all?lamin=${BOUNDS.lamin}&lomin=${BOUNDS.lomin}&lamax=${BOUNDS.lamax}&lomax=${BOUNDS.lomax}`;
        const response = await fetch(url);
        
        if (!response.ok) {
            throw new Error(`API error: ${response.status}`);
        }
        
        const data = await response.json();
        const states = data.states || [];
        updateMarkers(states);
        
        statsEl.textContent = `Tracking ${states.length} active flights`;
    } catch (error) {
        console.error("Failed to fetch flight data:", error);
        statsEl.textContent = `Error fetching. Retrying...`;
    }
};

// Initial fetch and polling loop
fetchFlightData();
setInterval(fetchFlightData, 10000); // 10 seconds default for OpenSky public API limit
