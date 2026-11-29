# Thermometer Control

Thermometer Control is a local web application for controlling temperature-measurement instruments and analyzing measurement data.

The interface is built with Angular. A Python server controls the VISA instruments, runs the measurement models, saves CSV logs, and serves the interface. The app is available only on the local computer.

## What the app can do

- Run or preview resistance and temperature measurements.
- Control a Keithley 2100 digital multimeter.
- Run a Keithley 2611 or 6221 current-source cycle.
- Use 2-wire or 4-wire resistance measurements.
- Monitor live temperature, resistance, current, voltage, and instrument messages.
- Plot and analyze temperature CSV files.
- Recalibrate raw resistance files for a selected thermoprobe.
- Edit application settings and current-cycle steps.

## Requirements

Install:

- Python 3.10 or newer
- Node.js 20.19 or newer
- npm
- VISA drivers and backend support for the instruments being used

Python dependencies are listed in `requirements.txt`.

## First-time setup

Open a terminal in the repository root.

### 1. Create a Python environment

Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Windows:

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### 2. Install and build the Angular interface

```bash
cd frontend
npm install
npm run build
cd ..
```

The compiled interface is written to `frontend/dist/thermometer-control/browser/`.

### 3. Start the application

Linux:

```bash
source .venv/bin/activate
python main.py
```

Windows:

```powershell
.venv\Scripts\Activate.ps1
python main.py
```

Then open:

```text
http://127.0.0.1:8765
```

The browser page should open automatically.

To stop the server, return to its terminal and press `Ctrl+C`.

## Starting without real instruments

The VISA resource list includes mock resources:

- `MOCK::2100`
- `MOCK::2611`
- `MOCK::6221`

Use these to check the interface and measurement flow without connected hardware. Real VISA resources are listed together with the mock resources.

Use mock instruments only for application testing. A measurement result from a mock instrument is simulated.

## Measurement station

The station page contains four areas:

- live measurement values;
- thermometer controls;
- current-cycle controls;
- recent instrument events.

### Run a thermometer measurement

1. Select the page **Measurement station**.
2. Select a digital multimeter in **Digital multimeter resource**.
3. Select the thermoprobe.
4. Select **2-wire** or **4-wire** resistance mode.
5. Set the measurement interval and average count.
6. Click **Start measurement**.

The live panels update as new values are received.

For 2-wire measurements, select a current-source resource in **Current source resource**. The app sets the source to 0.001 A and associates it with the 2-wire measurement.

Use **Start preview** to run live readings without creating a temperature log. Use **Stop** to stop the active measurement or preview.

For safety, never start a 2-wire measurement when another current-cycle measurement is already running.

### Run a current cycle

1. Select a Keithley 2611 or 6221 mock or real VISA resource.
2. Review or edit the **Cycle sequence**.
3. Click **Start cycle**.
4. Monitor current, voltage, and resistance in the source panel.
5. Click **Stop source** to stop the cycle and disconnect the source.

An active 2-wire thermometer measurement controls the source. Stop the thermometer before stopping or changing that source.

## Editing a current cycle

The cycle sequence contains an offset row followed by cycle steps.

Each row defines:

- **Current A**: source current in amperes;
- **Duration s**: step duration in seconds;
- **Digital I/O**: low or high.

The first row is the offset. It defines the initial current and waiting period.

Use the controls to:

- add a step;
- remove a step;
- edit values directly;
- import a JSON file;
- export the current sequence;
- save the sequence to settings.

The JSON format is a list of objects:

```json
[
  {
    "current": 0.001,
    "duration": 2,
    "digital_io": "low"
  },
  {
    "current": 0.002,
    "duration": 10,
    "digital_io": "high"
  }
]
```

The first step is treated as the offset. Subsequent steps are repeated according to the configured cycle count.

The sequence is saved in `input_files/settings.json` under `cycle_sequence`.

## Temperature plotter

Open **Temperature plotter** to process a temperature CSV file.

### CSV format

The file must contain at least:

```text
Timestamp
Temperature (Celsius)
```

An existing measurement log usually also includes resistance or temperature columns.

### Plot a file

1. Choose a CSV file under **Data source**.
2. Set the polynomial degree from 0 to 5.
3. Set the smoothing window in samples.
4. Set the minimum transition spacing.
5. Select the signals to display.
6. Click **Generate plot**.

The plot can show:

- raw temperature;
- compensated temperature;
- polynomial drift;
- smoothed temperature;
- transition points;
- rise/fall markers.

The summary panel reports average amplitude, rise time, and fall time.

### Batch analysis

1. Select one or more CSV files.
2. Click **Analyze selected files**.
3. Review the summary table.
4. Click **Download CSV** to export `result.csv`.

## Temperature recalibration

Open **Recalibration** to convert resistance values into temperature values.

The app applies:

```text
Temperature = (Resistance / R0 - 1) / TCR
```

### Recalibrate a file

1. Select a thermoprobe.
2. Confirm its R0 and TCR values.
3. Choose a CSV containing `Resistance (Ohms)`.
4. Click **Convert and download CSV**.

The downloaded file keeps the original columns and adds `Temperature (Celsius)`.

The original file is not modified.

## Settings

Open **Settings** to change:

- output folder;
- maximum live-plot points;
- maximum logger queue size;
- cycle count;
- tooltip visibility;
- digital I/O enablement.

Click **Save settings** to persist changes.

The app also shows the resolved input, output, and log folders.

### Data locations

The default settings are stored in:

```text
input_files/settings.json
```

Thermoprobe calibration values are read from:

```text
input_files/thermoprobes.csv
```

Measurement logs are written beneath the configured output folder in a date-stamped subfolder. Logs normally contain:

- current-cycle measurements;
- temperature measurements;
- raw resistance measurements.

Application logs are written beneath the configured log folder.

## Stopping safely

Before closing or stopping the server:

1. Stop every running thermometer measurement.
2. Stop every running current cycle.
3. Stop the preview if it is active.

The server disconnects registered instruments during shutdown.

Never rely on closing a browser tab as a way to stop an instrument. Use the app's **Stop** buttons or stop the server while no measurement is active.

## Troubleshooting

### The browser does not open

Open `http://127.0.0.1:8765` manually. Confirm that `python main.py` is still running.

### No VISA resources are shown

- Check instrument USB, Ethernet, or GPIB connections.
- Install and configure the VISA backend.
- Refresh the resource list.
- Try a mock resource first.

### `node` or `npm` is not found

Install Node.js 20.19 or newer and reopen the terminal before running Angular commands.

### The Angular page is unavailable

Build the frontend:

```bash
cd frontend
npm install
npm run build
cd ..
```

Then restart `python main.py`.

### A measurement stops unexpectedly

Check the recent instrument events in the station page. Also verify:

- VISA address;
- instrument mode;
- current range;
- voltage limit;
- selected thermoprobe;
- correct 2-wire or 4-wire setting.

## Running tests

Run the Python test suite from the repository root:

```bash
pytest
```

Build and verify the Angular interface:

```bash
cd frontend
npm run build
npm audit --omit=dev
```

## Packaging

Build the Angular interface first:

```bash
cd frontend
npm install
npm run build
cd ..
```

Then create the PyInstaller package:

```bash
python build.py
```

The package script requires the compiled Angular files in `frontend/dist/thermometer-control/browser/`.

## Project layout

```text
main.py                  Local server entry point
web_server.py            Browser API and static Angular server
apps/                    Existing application and instrument workflows
models/                  Python measurement models
controllers/             Measurement controllers
instruments/             VISA handlers and mock instruments
views/                   Existing Tkinter view support
input_files/             Settings, cycle, and probe configuration
frontend/                Angular interface
output_files/            Date-stamped measurement logs
logs/                    Application logs
utils_tests/             Utility and server tests
instruments_tests/       Instrument tests
```
