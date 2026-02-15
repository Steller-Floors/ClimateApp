/* =============================================
   ClimateApp — Indoor Climate Predictor
   =============================================
   APIs:
     - Zippopotam.us  → zip to lat/lon/city/state
     - Open-Meteo     → hourly forecast + past_days=2
   Psychrometrics:
     - Indoor RH from outdoor conditions at constant indoor temp
     - EMC via Hailwood-Horrobin for hardwood floor health
   ============================================= */

// ---- DOM refs ----
const zipInput = document.getElementById('zip-input');
const tempInput = document.getElementById('temp-input');
const searchBtn = document.getElementById('search-btn');
const locationEl = document.getElementById('location');
const locationTxt = document.getElementById('location-text');
const loaderEl = document.getElementById('loader');
const errorEl = document.getElementById('error');
const errorTxt = document.getElementById('error-text');
const legendEl = document.getElementById('legend');
const cardsEl = document.getElementById('cards-container');

// ---- Helpers ----
const show = (el) => (el.style.display = '');
const hide = (el) => (el.style.display = 'none');

function showError(msg) {
    errorTxt.textContent = msg;
    show(errorEl);
}

// ---- Restore last inputs from localStorage ----
(function restoreInputs() {
    const savedZip = localStorage.getItem('climate_zip');
    const savedTemp = localStorage.getItem('climate_temp');
    if (savedZip) zipInput.value = savedZip;
    if (savedTemp) tempInput.value = savedTemp;
})();

// ---- Event Listeners ----
searchBtn.addEventListener('click', handleSearch);
zipInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') handleSearch(); });
tempInput.addEventListener('change', () => {
    localStorage.setItem('climate_temp', tempInput.value);
    // Re-render if we already have weather data cached
    if (window._lastWeatherData) {
        renderCards(window._lastWeatherData, parseFloat(tempInput.value));
    }
});

// ---- Main Search Handler ----
async function handleSearch() {
    const zip = zipInput.value.trim();
    if (!/^\d{5}$/.test(zip)) {
        showError('Please enter a valid 5-digit US zip code.');
        return;
    }

    const indoorTemp = parseFloat(tempInput.value) || 72;

    // Save to localStorage
    localStorage.setItem('climate_zip', zip);
    localStorage.setItem('climate_temp', indoorTemp);

    // Reset UI
    hide(errorEl);
    hide(legendEl);
    cardsEl.innerHTML = '';
    show(loaderEl);

    try {
        // 1. Geocode zip
        const geo = await geocodeZip(zip);
        locationTxt.textContent = `${geo.city}, ${geo.state}`;
        show(locationEl);

        // 2. Fetch weather
        const weather = await fetchWeather(geo.lat, geo.lon);

        // 3. Process into day buckets
        const days = processWeatherData(weather);
        window._lastWeatherData = days; // cache for temp slider re-render

        // 4. Render
        hide(loaderEl);
        show(legendEl);
        renderCards(days, indoorTemp);

    } catch (err) {
        hide(loaderEl);
        showError(err.message || 'Something went wrong. Please try again.');
        console.error(err);
    }
}

// ---- API: Geocode Zip ----
async function geocodeZip(zip) {
    const res = await fetch(`https://api.zippopotam.us/us/${zip}`);
    if (!res.ok) throw new Error(`Zip code "${zip}" not found. Please check and try again.`);
    const data = await res.json();
    const place = data.places[0];
    return {
        lat: parseFloat(place.latitude),
        lon: parseFloat(place.longitude),
        city: place['place name'],
        state: place['state abbreviation'],
    };
}

// ---- API: Fetch Weather ----
async function fetchWeather(lat, lon) {
    const params = new URLSearchParams({
        latitude: lat,
        longitude: lon,
        hourly: 'temperature_2m,relative_humidity_2m,surface_pressure',
        temperature_unit: 'fahrenheit',
        past_days: '2',
        forecast_days: '3', // today + 2 ahead
        timezone: 'auto',
    });

    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!res.ok) throw new Error('Weather data unavailable. Please try again later.');
    return res.json();
}

// ---- Process API Data into Day Buckets ----
function processWeatherData(api) {
    const times = api.hourly.time;           // ISO strings
    const temps = api.hourly.temperature_2m;
    const rhs = api.hourly.relative_humidity_2m;
    const press = api.hourly.surface_pressure;

    // Group by date
    const dayMap = {};
    times.forEach((t, i) => {
        const dateStr = t.slice(0, 10); // "YYYY-MM-DD"
        if (!dayMap[dateStr]) dayMap[dateStr] = { date: dateStr, hours: [] };
        dayMap[dateStr].hours.push({
            hour: parseInt(t.slice(11, 13), 10),
            temp: temps[i],
            rh: rhs[i],
            pressure: press[i],
        });
    });

    // Sort by date and return array
    return Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));
}

// ---- Psychrometric Calculations ----

/** Convert °F to °C */
function fToC(f) { return (f - 32) * 5 / 9; }

/**
 * Indoor RH estimate.
 * When outdoor air enters a building and is heated/cooled to T_in,
 * the absolute humidity stays ~constant so RH changes.
 * Approximation: RH_in ≈ RH_out × exp(0.06235 × (T_out_C − T_in_C))
 * Capped at 55% when outdoor temp ≥ 74°F (high-humidity summer cap from Template.xlsx)
 */
function indoorRH(outdoorTempF, outdoorRH, indoorTempF) {
    const tOutC = fToC(outdoorTempF);
    const tInC = fToC(indoorTempF);
    let rh = (outdoorRH / 100) * Math.exp(0.06235398 * (tOutC - tInC));
    // Cap at 55% when hot & humid outside (from Template.xlsx logic)
    if (rh > 0.55 && outdoorTempF >= 74) rh = 0.55;
    return Math.max(0, Math.min(1, rh)); // 0-1
}

/**
 * EMC (Equilibrium Moisture Content) via Hailwood-Horrobin equation.
 * Input: temperature in °F, RH as 0-1 fraction.
 * Returns EMC as a percentage.
 */
function calcEMC(tempF, rhFraction) {
    const T = tempF;
    const h = rhFraction;
    if (h <= 0 || h >= 1) return 0;

    const W = 330 + 0.452 * T + 0.00415 * T * T;
    const K1 = 0.791 + 0.000463 * T - 0.000000844 * T * T;
    const K2 = 6.34 + 0.000775 * T - 0.0000935 * T * T;

    const emc = (1800 / W) * ((K1 * h) / (1 - K1 * h) + (K1 * K2 * h + 2 * K1 * K1 * K2 * K2 * h * h) / (1 + K1 * K2 * h + K1 * K1 * K2 * K2 * h * h));
    return Math.max(0, emc);
}

/**
 * Dew point from temperature (°F) and RH (0-1). Returns °F.
 * Uses Magnus formula.
 */
function dewPoint(tempF, rhFraction) {
    const tC = fToC(tempF);
    const a = 17.625;
    const b = 243.04;
    const gamma = Math.log(rhFraction) + (a * tC) / (b + tC);
    const dpC = (b * gamma) / (a - gamma);
    return dpC * 9 / 5 + 32;
}

/** EMC health status */
function emcStatus(emc) {
    if (emc >= 6 && emc <= 9) return { label: 'Ideal', cls: 'ideal' };
    if ((emc >= 4 && emc < 6) || (emc > 9 && emc <= 12)) return { label: 'Caution', cls: 'caution' };
    return { label: 'Risk', cls: 'risk' };
}

// ---- Rendering ----

function renderCards(days, indoorTempF) {
    cardsEl.innerHTML = '';
    const todayStr = new Date().toISOString().slice(0, 10);

    days.forEach((day) => {
        const isToday = day.date === todayStr;
        const dt = new Date(day.date + 'T12:00:00');
        const dayName = isToday ? 'Today' : dt.toLocaleDateString('en-US', { weekday: 'long' });
        const dateLabel = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

        // Outdoor aggregates
        const validHours = day.hours.filter(h => h.temp !== null && h.rh !== null);
        if (validHours.length === 0) return;

        const hiTemp = Math.max(...validHours.map(h => h.temp));
        const loTemp = Math.min(...validHours.map(h => h.temp));
        const hiRH = Math.max(...validHours.map(h => h.rh));
        const loRH = Math.min(...validHours.map(h => h.rh));
        const presHours = validHours.filter(h => h.pressure != null);
        const hiPres = presHours.length ? Math.max(...presHours.map(h => h.pressure)) : null;
        const loPres = presHours.length ? Math.min(...presHours.map(h => h.pressure)) : null;

        // Indoor aggregates (average across hours)
        const indoorRHs = validHours.map(h => indoorRH(h.temp, h.rh, indoorTempF));
        const avgIndoorRH = indoorRHs.reduce((s, v) => s + v, 0) / indoorRHs.length;
        const avgEMC = calcEMC(indoorTempF, avgIndoorRH);
        const avgDP = dewPoint(indoorTempF, avgIndoorRH);
        const status = emcStatus(avgEMC);

        // Build card
        const card = document.createElement('div');
        card.className = `day-card${isToday ? ' today' : ''}`;
        card.innerHTML = `
      <div class="card-header">
        <div class="card-day-info">
          <span class="card-day-name">${dayName}</span>
          <span class="card-date">${dateLabel}</span>
        </div>
        ${isToday ? '<span class="card-badge">Now</span>' : ''}
      </div>

      <div class="card-metrics">
        <div class="metric">
          <div class="metric-label">Temp</div>
          <div class="metric-value">${Math.round(hiTemp)}°<span class="metric-sub"> / ${Math.round(loTemp)}°</span></div>
        </div>
        <div class="metric">
          <div class="metric-label">Humidity</div>
          <div class="metric-value">${Math.round(hiRH)}%<span class="metric-sub"> / ${Math.round(loRH)}%</span></div>
        </div>
        <div class="metric">
          <div class="metric-label">Pressure</div>
          <div class="metric-value">${hiPres !== null ? hiPres.toFixed(0) : '—'}<span class="metric-sub"> / ${loPres !== null ? loPres.toFixed(0) : '—'} hPa</span></div>
        </div>
      </div>

      <div class="card-indoor">
        <div class="indoor-label">Indoors at ${Math.round(indoorTempF)}°F</div>
        <div class="indoor-metrics">
          <div class="metric">
            <div class="metric-label">Indoor RH</div>
            <div class="metric-value">${(avgIndoorRH * 100).toFixed(1)}%</div>
          </div>
          <div class="metric">
            <div class="metric-label">Dew Point</div>
            <div class="metric-value">${avgDP.toFixed(1)}°</div>
          </div>
          <div class="metric">
            <div class="metric-label">EMC</div>
            <div class="metric-value">${avgEMC.toFixed(1)}%</div>
            <div class="emc-status ${status.cls}">${status.label}</div>
          </div>
        </div>
      </div>

      <div class="hourly-detail" id="hourly-${day.date}">
        <div class="hourly-table-wrap">
          <table class="hourly-table">
            <thead>
              <tr>
                <th>Hour</th>
                <th>Temp °F</th>
                <th>RH %</th>
                <th>hPa</th>
                <th>In RH %</th>
                <th>EMC %</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${validHours.map(h => {
            const iRH = indoorRH(h.temp, h.rh, indoorTempF);
            const hEMC = calcEMC(indoorTempF, iRH);
            const hSt = emcStatus(hEMC);
            const hourLabel = h.hour === 0 ? '12 AM' :
                h.hour < 12 ? `${h.hour} AM` :
                    h.hour === 12 ? '12 PM' :
                        `${h.hour - 12} PM`;
            return `<tr>
                  <td>${hourLabel}</td>
                  <td>${h.temp !== null ? h.temp.toFixed(1) : '—'}</td>
                  <td>${h.rh !== null ? Math.round(h.rh) : '—'}</td>
                  <td>${h.pressure !== null ? h.pressure.toFixed(0) : '—'}</td>
                  <td>${(iRH * 100).toFixed(1)}</td>
                  <td>${hEMC.toFixed(1)}</td>
                  <td><span class="emc-status ${hSt.cls}">${hSt.label}</span></td>
                </tr>`;
        }).join('')}
            </tbody>
          </table>
        </div>
      </div>
      <div class="expand-hint">Tap to see hourly detail</div>
    `;

        // Toggle hourly detail
        card.addEventListener('click', () => {
            const detail = card.querySelector('.hourly-detail');
            detail.classList.toggle('open');
            const hint = card.querySelector('.expand-hint');
            hint.textContent = detail.classList.contains('open') ? 'Tap to collapse' : 'Tap to see hourly detail';
        });

        cardsEl.appendChild(card);
    });
}
