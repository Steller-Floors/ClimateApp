# ClimateApp — Indoor Climate Predictor for Hardwood Floors

A mobile-friendly web app that predicts **indoor humidity** and **Equilibrium Moisture Content (EMC)** for hardwood floor health based on local outdoor weather conditions.

## How It Works

1. Enter a **US zip code** and your **indoor temperature** (°F)
2. The app fetches real-time weather data (2 days ago → today → 2 days ahead)
3. Psychrometric formulas convert outdoor conditions into predicted indoor climate
4. **EMC** is calculated via the Hailwood-Horrobin equation — the industry standard for wood moisture equilibrium

## What You See

Each day card shows:
- **Outdoor:** High/low temperature, humidity, and pressure
- **Indoor:** Predicted RH, dew point, and EMC at your set thermostat temperature
- **Floor Health Status:** Color-coded EMC indicator (🟢 Ideal 6–9% · 🟡 Caution 4–6%/9–12% · 🔴 Risk <4%/>12%)
- **Hourly Detail:** Tap any card to expand hour-by-hour readings

## Template.xlsx

The spreadsheet at the root of this repo documents the underlying formulas for transforming local climate data into interior climate predictions. Sheets:

| Sheet | Purpose |
|-------|---------|
| **Hourly** | Raw outdoor observations (dry bulb, dew point, humidity, pressure) |
| **Indoor Constant temp** | Computes indoor RH, dew point, specific humidity, and EMC at a fixed indoor temperature |
| **Sheet5** | Combined view with EMC health band alerts |
| **Chart1** | Visualization of indoor RH and EMC over time |

### Key Formulas

- **Indoor RH** ≈ Outdoor RH × exp(0.06235 × (T_outdoor_C − T_indoor_C)), capped at 55% when T_outdoor ≥ 74°F
- **EMC** = Hailwood-Horrobin equation: `(1800/W) × [Kh/(1-Kh) + (KKh + 2K²K²h²)/(1+KKh+K²K²h²)]`
- **Dew Point** = Magnus formula from indoor RH and temperature

## APIs Used (No Keys Required)

- [Zippopotam.us](http://www.zippopotam.us/) — Zip code geocoding
- [Open-Meteo](https://open-meteo.com/) — Weather forecast + historical data

## Running Locally

```bash
# Serve with any static file server
python3 -m http.server 8080
# Open http://localhost:8080
```

## Future: Automated Monitoring

Planned: daily noon/midnight readings across all customer zip codes for up to a year of historical data, enabling proactive floor health alerts.
