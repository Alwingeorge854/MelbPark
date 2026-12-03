/**
 * MelbPark Live - Melbourne On-Street Parking Tracker
 * Core Application Logic
 */

// --- Application State ---
const state = {
    allBays: [],           // All parking bays fetched from API
    filteredBays: [],      // Filtered bays based on search and filters
    map: null,             // Leaflet Map instance
    markerGroup: null,     // Layer group for map markers
    markersMap: new Map(), // Mapping from kerbsideid -> circleMarker
    activeFilter: 'all',   // 'all' | 'vacant' | 'occupied'
    searchQuery: '',       // User input search string
    selectedBay: null,     // Currently selected parking bay
    autoRefreshInterval: null,
    isFetching: false
};

// --- API Configuration ---
const API_BASE_URL = 'https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets/on-street-parking-bay-sensors/records';
const RECORDS_PER_PAGE = 100;

// --- Map Custom Tiles ---
const DARK_MAP_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const MAP_ATTRIBUTION = 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ';
const CBD_COORDINATES = [-37.8136, 144.9631]; // Center of Melbourne CBD

// --- Initialize App ---
document.addEventListener('DOMContentLoaded', () => {
    initMap();
    setupEventListeners();
    fetchLiveData();
    startAutoRefresh();
});

// --- Map Initialization ---
function initMap() {
    // Enable Canvas rendering via preferCanvas: true for high-performance markers drawing
    state.map = L.map('map', {
        preferCanvas: true,
        zoomControl: false // We will position zoom control on bottom right
    }).setView(CBD_COORDINATES, 15);

    // 100% Free Tile Layers (No API Key Required)
    const esriDark = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
        maxNativeZoom: 16,
        maxZoom: 20
    });

    const esriLight = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
        maxNativeZoom: 16,
        maxZoom: 20
    });

    const esriTopo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
        maxNativeZoom: 19,
        maxZoom: 20
    });

    const esriSatellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri &mdash; DigitalGlobe, GeoEye',
        maxNativeZoom: 19,
        maxZoom: 20
    });

    const osmStandard = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxNativeZoom: 19,
        maxZoom: 20
    });

    // Default tile layer (Dark Mode)
    esriDark.addTo(state.map);

    // Layer selection control
    const baseMaps = {
        "Dark Theme (Esri)": esriDark,
        "Light Theme (Esri)": esriLight,
        "Street Topo (Esri)": esriTopo,
        "Satellite (Esri)": esriSatellite,
        "Standard (OSM)": osmStandard
    };

    L.control.layers(baseMaps, null, { position: 'topright' }).addTo(state.map);

    // Reposition zoom controls
    L.control.zoom({
        position: 'bottomright'
    }).addTo(state.map);

    // Group to hold all circle markers
    state.markerGroup = L.layerGroup().addTo(state.map);
}

// --- Fetch Live Data ---
async function fetchLiveData() {
    if (state.isFetching) return;
    
    state.isFetching = true;
    showLoadingState(true);
    
    try {
        updateSyncStatus('Updating...', 'yellow');
        
        // Step 1: Fetch page 1 to get total count
        const firstPageUrl = `${API_BASE_URL}?limit=${RECORDS_PER_PAGE}&offset=0`;
        const response = await fetch(firstPageUrl);
        if (!response.ok) throw new Error('API request failed');
        
        const data = await response.json();
        const totalCount = data.total_count || 0;
        let records = data.results || [];
        
        // Step 2: Fetch remaining records in parallel if there are more
        if (totalCount > RECORDS_PER_PAGE) {
            const pagesCount = Math.ceil(totalCount / RECORDS_PER_PAGE);
            const fetchPromises = [];
            
            // Build pagination URLs
            for (let i = 1; i < pagesCount; i++) {
                const offset = i * RECORDS_PER_PAGE;
                const pageUrl = `${API_BASE_URL}?limit=${RECORDS_PER_PAGE}&offset=${offset}`;
                
                // Fetch page and catch errors individually so one failure doesn't break everything
                const fetchPromise = fetch(pageUrl)
                    .then(res => {
                        if (!res.ok) throw new Error(`Failed to fetch offset ${offset}`);
                        return res.json();
                    })
                    .then(pageData => pageData.results || [])
                    .catch(err => {
                        console.warn(err.message);
                        return []; // return empty array on failure
                    });
                
                fetchPromises.push(fetchPromise);
            }
            
            // Wait for all pages to download in parallel
            const additionalRecordsArrays = await Promise.all(fetchPromises);
            
            // Combine all pages
            additionalRecordsArrays.forEach(arr => {
                records = records.concat(arr);
            });
        }
        
        // Normalize and store the results
        state.allBays = records
            .filter(r => r.location && r.location.lat && r.location.lon) // Ensure location exists
            .map(normalizeRecord);
            
        console.log(`Successfully loaded ${state.allBays.length} active parking sensors.`);
        
        // Apply current filters and search
        applyFiltersAndSearch();
        
        // Update statistics
        updateStats();
        
        // Update Sync Header
        const now = new Date();
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        updateSyncStatus(`Last updated: ${timeStr}`, 'green');
        
    } catch (error) {
        console.error('Error fetching Melbourne parking data:', error);
        updateSyncStatus('Sync error: Offline data loaded', 'red');
        
        // If we have no data, show error state in list
        if (state.allBays.length === 0) {
            showErrorState();
        }
    } finally {
        state.isFetching = false;
        showLoadingState(false);
    }
}

// --- Data Normalization ---
function normalizeRecord(record) {
    return {
        id: record.kerbsideid,
        status: record.status_description || 'Unknown', // 'Unoccupied' or 'Present'
        lat: record.location.lat,
        lon: record.location.lon,
        zone: record.zone_number || 'N/A',
        lastUpdated: record.lastupdated ? new Date(record.lastupdated) : null,
        statusTimestamp: record.status_timestamp ? new Date(record.status_timestamp) : null
    };
}

// --- Render Map Markers ---
function renderMapMarkers() {
    // Clear existing layers
    state.markerGroup.clearLayers();
    state.markersMap.clear();

    state.filteredBays.forEach(bay => {
        const isVacant = bay.status.toLowerCase() === 'unoccupied';
        const color = isVacant ? 'var(--color-emerald)' : 'var(--color-rose)';
        
        // Create canvas circle marker
        const marker = L.circleMarker([bay.lat, bay.lon], {
            radius: 6,
            fillColor: color,
            color: '#ffffff',
            weight: 1.5,
            opacity: 0.6,
            fillOpacity: 0.85
        });

        // Set popup content
        const statusText = isVacant ? 'Available' : 'Occupied';
        const statusClass = isVacant ? 'vacant' : 'occupied';
        const durationText = getDurationText(bay.statusTimestamp);
        const lastUpdatedStr = bay.lastUpdated ? bay.lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Unknown';
        
        const popupContent = `
            <div class="custom-popup-content">
                <div class="popup-title-row">
                    <h4>Bay #${bay.id}</h4>
                    <span class="popup-status ${statusClass}">${statusText}</span>
                </div>
                <div class="popup-detail"><strong>Zone:</strong> ${bay.zone}</div>
                <div class="popup-detail"><strong>Duration:</strong> ${durationText}</div>
                <div class="popup-detail"><strong>Synced:</strong> ${lastUpdatedStr}</div>
                <a href="https://www.google.com/maps/dir/?api=1&destination=${bay.lat},${bay.lon}" 
                   target="_blank" class="popup-nav-link">
                   <i class="fa-solid fa-location-arrow"></i> Directions
                </a>
            </div>
        `;

        marker.bindPopup(popupContent, {
            className: 'custom-popup',
            offset: L.point(0, -6)
        });

        // Event listener
        marker.on('click', () => {
            selectBay(bay, 'map');
        });

        // Add to map group and map registry
        marker.addTo(state.markerGroup);
        state.markersMap.set(bay.id, marker);
    });
}

// --- Render Sidebar List ---
function renderList() {
    const listContainer = document.getElementById('spots-list');
    const listCountLabel = document.getElementById('list-count');
    
    // Clear list
    listContainer.innerHTML = '';
    
    const count = state.filteredBays.length;
    listCountLabel.textContent = `Showing ${count} bay${count === 1 ? '' : 's'}`;
    
    if (count === 0) {
        listContainer.innerHTML = `
            <div class="empty-placeholder">
                <i class="fa-solid fa-square-parking"></i>
                <p>No parking spots match your search criteria.</p>
            </div>
        `;
        return;
    }
    
    // Optimize performance: Only render first 100 items in DOM list
    // This avoids blocking the main thread when typing searches
    const itemsToRender = state.filteredBays.slice(0, 100);
    
    itemsToRender.forEach(bay => {
        const isVacant = bay.status.toLowerCase() === 'unoccupied';
        const statusClass = isVacant ? 'available' : 'occupied';
        const spotCard = document.createElement('div');
        spotCard.className = `spot-item ${state.selectedBay && state.selectedBay.id === bay.id ? 'active-spot' : ''}`;
        spotCard.dataset.id = bay.id;
        
        spotCard.innerHTML = `
            <div class="spot-info">
                <div class="spot-id-row">
                    <span class="status-indicator-dot ${statusClass}"></span>
                    <h4>Bay #${bay.id}</h4>
                </div>
                <span class="spot-details-sub">Zone ${bay.zone} &bull; ${isVacant ? 'Available' : 'Occupied'}</span>
            </div>
            <button class="locate-btn" title="Locate on Map">
                <i class="fa-solid fa-crosshairs"></i>
            </button>
        `;
        
        // Add click listener
        spotCard.addEventListener('click', (e) => {
            selectBay(bay, 'list');
        });
        
        listContainer.appendChild(spotCard);
    });
    
    // Display indicator if there are more than 100 results
    if (count > 100) {
        const notice = document.createElement('div');
        notice.style.padding = '12px 0';
        notice.style.textAlign = 'center';
        notice.style.fontSize = '12px';
        notice.style.color = 'var(--text-muted)';
        notice.style.borderTop = '1px dashed var(--border-color)';
        notice.textContent = `... and ${count - 100} more bays. Refine search to see details.`;
        listContainer.appendChild(notice);
    }
}

// --- Select a Parking Spot ---
function selectBay(bay, source) {
    state.selectedBay = bay;
    
    // 1. Highlight list item
    document.querySelectorAll('.spot-item').forEach(item => {
        item.classList.remove('active-spot');
        if (parseInt(item.dataset.id) === bay.id) {
            item.classList.add('active-spot');
        }
    });
    
    // 2. Open drawer panel
    updateDetailDrawer(bay);
    
    // 3. Handle map zoom/popup
    const marker = state.markersMap.get(bay.id);
    if (marker) {
        if (source === 'list') {
            state.map.flyTo([bay.lat, bay.lon], 18, {
                animate: true,
                duration: 1.0
            });
            // Open popup slightly after flying
            setTimeout(() => {
                marker.openPopup();
            }, 1000);
        }
    }
}

// --- Update Detail Panel ---
function updateDetailDrawer(bay) {
    const panel = document.getElementById('detail-panel');
    const idLabel = document.getElementById('detail-id');
    const badge = document.getElementById('detail-status-badge');
    const zoneLabel = document.getElementById('detail-zone');
    const durationLabel = document.getElementById('detail-duration');
    const updatedLabel = document.getElementById('detail-updated');
    const coordsLabel = document.getElementById('detail-coords');
    const navBtn = document.getElementById('detail-nav-btn');
    
    idLabel.textContent = `Bay #${bay.id}`;
    zoneLabel.textContent = `Zone: ${bay.zone}`;
    coordsLabel.textContent = `${bay.lat.toFixed(6)}, ${bay.lon.toFixed(6)}`;
    navBtn.href = `https://www.google.com/maps/dir/?api=1&destination=${bay.lat},${bay.lon}`;
    
    const isVacant = bay.status.toLowerCase() === 'unoccupied';
    badge.textContent = isVacant ? 'Available' : 'Occupied';
    badge.className = `status-badge ${isVacant ? 'vacant' : 'occupied'}`;
    
    durationLabel.textContent = getDurationText(bay.statusTimestamp);
    
    if (bay.lastUpdated) {
        updatedLabel.textContent = bay.lastUpdated.toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    } else {
        updatedLabel.textContent = 'Unknown';
    }
    
    panel.classList.add('show');
}

// --- Calculate and Update Sidebar Stats ---
function updateStats() {
    const total = state.allBays.length;
    const vacant = state.allBays.filter(b => b.status.toLowerCase() === 'unoccupied').length;
    const occupied = total - vacant;
    const rate = total > 0 ? ((vacant / total) * 100).toFixed(1) : 0;
    
    document.getElementById('stats-total').textContent = total.toLocaleString();
    document.getElementById('stats-vacant').textContent = vacant.toLocaleString();
    document.getElementById('stats-occupied').textContent = occupied.toLocaleString();
    document.getElementById('stats-rate').textContent = `${rate}%`;
}

// --- Apply Search and Filter ---
function applyFiltersAndSearch() {
    state.filteredBays = state.allBays.filter(bay => {
        // Status filter matching
        let matchesStatus = true;
        if (state.activeFilter === 'vacant') {
            matchesStatus = bay.status.toLowerCase() === 'unoccupied';
        } else if (state.activeFilter === 'occupied') {
            matchesStatus = bay.status.toLowerCase() === 'present';
        }
        
        // Search query matching (matches KerbsideID or Zone number)
        let matchesSearch = true;
        if (state.searchQuery.trim() !== '') {
            const query = state.searchQuery.toLowerCase();
            const idMatch = bay.id.toString().toLowerCase().includes(query);
            const zoneMatch = bay.zone.toString().toLowerCase().includes(query);
            matchesSearch = idMatch || zoneMatch;
        }
        
        return matchesStatus && matchesSearch;
    });

    renderMapMarkers();
    renderList();
}

// --- Setup Event Listeners ---
function setupEventListeners() {
    // Refresh Button Click
    const refreshBtn = document.getElementById('refresh-btn');
    refreshBtn.addEventListener('click', () => {
        fetchLiveData();
    });

    // Auto-Refresh Toggle
    const autoToggle = document.getElementById('auto-refresh-toggle');
    autoToggle.addEventListener('change', (e) => {
        if (e.target.checked) {
            startAutoRefresh();
        } else {
            stopAutoRefresh();
        }
    });

    // Clear Search Button
    const searchInput = document.getElementById('search-input');
    const clearBtn = document.getElementById('clear-search-btn');
    
    searchInput.addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        if (state.searchQuery.length > 0) {
            clearBtn.style.display = 'block';
        } else {
            clearBtn.style.display = 'none';
        }
        applyFiltersAndSearch();
    });

    clearBtn.addEventListener('click', () => {
        searchInput.value = '';
        state.searchQuery = '';
        clearBtn.style.display = 'none';
        applyFiltersAndSearch();
        searchInput.focus();
    });

    // Filter Buttons Click
    const filterBtns = document.querySelectorAll('.filter-btn');
    filterBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            filterBtns.forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            
            state.activeFilter = e.target.dataset.filter;
            applyFiltersAndSearch();
        });
    });

    // Close Detail Panel Button
    const closeDetailBtn = document.getElementById('close-detail-btn');
    closeDetailBtn.addEventListener('click', () => {
        document.getElementById('detail-panel').classList.remove('show');
        state.selectedBay = null;
        document.querySelectorAll('.spot-item').forEach(item => item.classList.remove('active-spot'));
    });

    // Mobile Sidebar Toggle
    const sidebarToggle = document.getElementById('sidebar-toggle');
    const sidebar = document.getElementById('sidebar');
    sidebarToggle.addEventListener('click', () => {
        sidebar.classList.toggle('open');
        const isOpen = sidebar.classList.contains('open');
        sidebarToggle.innerHTML = isOpen ? '<i class="fa-solid fa-xmark"></i>' : '<i class="fa-solid fa-bars"></i>';
    });
    
    // Close sidebar on click outside on mobile
    state.map.on('click', () => {
        if (window.innerWidth <= 900) {
            sidebar.classList.remove('open');
            sidebarToggle.innerHTML = '<i class="fa-solid fa-bars"></i>';
        }
    });
}

// --- Helpers ---

// Calculate human-friendly duration since sensor status changed
function getDurationText(timestamp) {
    if (!timestamp) return 'Unknown';
    
    const now = new Date();
    const diffMs = now - timestamp;
    const diffMins = Math.floor(diffMs / 60000);
    
    if (diffMins < 0) return 'Just now'; // Handle system clock drift
    
    if (diffMins < 60) {
        return `${diffMins} min${diffMins === 1 ? '' : 's'}`;
    }
    
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) {
        const minsRemaining = diffMins % 60;
        return `${diffHours} hr${diffHours === 1 ? '' : 's'} ${minsRemaining > 0 ? `${minsRemaining}m` : ''}`;
    }
    
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays} day${diffDays === 1 ? '' : 's'}`;
}

// Toggle Refresh Button Spin & Sync State Loading UI
function showLoadingState(show) {
    const icon = document.getElementById('refresh-icon');
    if (show) {
        icon.classList.add('spin');
    } else {
        icon.classList.remove('spin');
    }
}

// Update Sync Dot and Banner Text
function updateSyncStatus(text, colorClass) {
    const dot = document.getElementById('sync-dot');
    const textLabel = document.getElementById('sync-text');
    
    dot.className = `status-dot ${colorClass}`;
    if (colorClass === 'yellow') {
        dot.classList.add('pulse');
    } else {
        dot.classList.remove('pulse');
    }
    textLabel.textContent = text;
}

// Show error loading placeholders
function showErrorState() {
    const listContainer = document.getElementById('spots-list');
    listContainer.innerHTML = `
        <div class="empty-placeholder">
            <i class="fa-solid fa-triangle-exclamation" style="color: var(--color-rose);"></i>
            <p>Failed to sync with Melbourne Open Data API.</p>
            <p style="font-size: 12px; margin-top: -8px;">Please check your internet connection and click sync to retry.</p>
        </div>
    `;
}

// Start Auto-Refresh Timers
function startAutoRefresh() {
    stopAutoRefresh(); // Clear any existing
    state.autoRefreshInterval = setInterval(() => {
        console.log('Auto-refreshing parking data...');
        fetchLiveData();
    }, 60000); // refresh every 60 seconds
}

function stopAutoRefresh() {
    if (state.autoRefreshInterval) {
        clearInterval(state.autoRefreshInterval);
        state.autoRefreshInterval = null;
    }
}
