import csv
import io
import json
import logging
import math
import mimetypes
import os
import threading
import urllib.parse
import webbrowser
import subprocess
from datetime import datetime
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import pandas as pd

from instruments.instrument_manager import InstrumentManager
from models.current_cycle_model import CurrentCycleModel
from models.thermometer_model import ThermometerModel
from utils.constants import UI
from utils.measurement_profile import MeasurementProfile
from utils.settings_utils import SettingManager, load_probe_data, load_tooltip_data


ROOT = Path(__file__).resolve().parent
SETTINGS_PATH = ROOT / "input_files" / "settings.json"
MAX_UPLOAD_SIZE = 25 * 1024 * 1024
logger = logging.getLogger("temperature_control.web")


class ModelObserver:
    def __init__(self, bridge, channel):
        self.bridge = bridge
        self.channel = channel

    def update(self, *values):
        self.bridge.record_update(self.channel, values)

    def log(self, message_type, message):
        self.bridge.record_log(message_type, message)


class AngularBridge:
    editable_settings = {
        "selected_output_folder",
        "input_folder",
        "output_folder",
        "log_folder",
        "show_tooltip",
        "enable_digital_io",
        "max_points_to_plot",
        "max_queue_size",
        "interval",
        "avg_count",
        "wire_mode",
        "probe",
        "cycles",
        "cycle_sequence",
    }

    def __init__(self, project_root=ROOT):
        self.project_root = Path(project_root).resolve()
        self.setting_manager = SettingManager(str(self.project_root / "input_files" / "settings.json"))
        self.input_path = _resolve_configured_folder(
            self.project_root,
            self.setting_manager.load_setting("input_files"),
        )
        selected_output = self.setting_manager.load_setting("selected_output_folder")
        selected_path = (
            _resolve_configured_folder(self.project_root, selected_output)
            if selected_output
            else None
        )
        if selected_path and selected_path.is_dir():
            output_root = selected_path
        else:
            output_root = _resolve_configured_folder(
                self.project_root,
                self.setting_manager.load_setting("output_files"),
            )
        self.output_path = output_root / datetime.now().strftime("%Y-%m-%d")
        self.output_path.mkdir(parents=True, exist_ok=True)
        self.max_points_to_plot = int(
            self.setting_manager.load_setting(UI.MAX_POINTS_TO_PLOT) or 500
        )

        self.instrument_manager = InstrumentManager(show_dialogs=False)
        self.probes = load_probe_data(str(self.input_path / "thermoprobes.csv"))
        self.lock = threading.RLock()
        self.logs = []
        self.data = {
            "thermometer": {"points": []},
            "current": {"points": []},
        }
        self.two_wire_source_active = False
        self.combined_running = False

        current_profile = MeasurementProfile(
            name="Current/Voltage/Resistance",
            headers=["Timestamp", "Current (A)", "Voltage (V)", "Resistance (Ohms)"],
            y1_label="Current (A)",
            y2_label="Voltage (V)",
            measure_func=lambda source: source.measure(),
            post_process_func=lambda current, voltage: voltage / current
            if voltage is not None and current
            else float("nan"),
        )
        thermometer_profile = MeasurementProfile(
            name="Resistance/Temperature",
            headers=["Timestamp", "Resistance (Ohms)", "Temperature (Celsius)"],
            y1_label="Resistance (Ohms)",
            y2_label="Temperature (°C)",
            measure_func=lambda dmm, source=None: (
                dmm.measure()
                if source is None
                else {
                    "resistance": dmm.measure()["resistance"] / source.get_current()
                    if source.get_current()
                    else 0.001
                }
            ),
            post_process_func=lambda resistance, r0, tcr: (resistance / r0 - 1) / tcr
            if r0 > 0 and tcr > 0
            else float("nan"),
        )

        self.current_model = CurrentCycleModel(
            self.instrument_manager,
            self.setting_manager,
            current_profile,
            str(self.output_path / "current_cycle"),
        )
        self.thermometer_model = ThermometerModel(
            self.instrument_manager,
            self.setting_manager,
            thermometer_profile,
            str(self.input_path),
            str(self.output_path / "thermometer"),
            current_source_app_controller=self,
        )
        self.current_model.attach(ModelObserver(self, "current"))
        self.thermometer_model.attach(ModelObserver(self, "thermometer"))

    def record_update(self, channel, values):
        should_stop_combined = False
        record_point = True
        with self.lock:
            if channel == "thermometer":
                running, preview, timestamp, resistance, temperature = values
                point = {
                    "time": _json_number(timestamp),
                    "resistance": _json_number(resistance),
                    "temperature": _json_number(temperature),
                }
                self.data[channel]["running"] = bool(running)
                self.data[channel]["preview"] = bool(preview)
                record_point = not preview
            else:
                running, timestamp, current, voltage, resistance = values
                point = {
                    "time": _json_number(timestamp),
                    "current": _json_number(current),
                    "voltage": _json_number(voltage),
                    "resistance": _json_number(resistance),
                }
                self.data[channel]["running"] = bool(running)
                should_stop_combined = channel == "current" and not running and self.combined_running
            if point["time"] is not None and record_point:
                self.data[channel]["points"].append(point)
                del self.data[channel]["points"][:-self.max_points_to_plot]
        if should_stop_combined:
            self.stop_combined()

    def _clear_points(self, channel):
        with self.lock:
            self.data[channel]["points"].clear()

    def record_log(self, message_type, message):
        with self.lock:
            self.logs.append({
                "time": datetime.now().strftime("%H:%M:%S"),
                "level": str(message_type),
                "message": str(message),
            })
            del self.logs[:-300]

    def status(self):
        with self.lock:
            thermometer = self.thermometer_model
            current = self.current_model
            return {
                "thermometer": {
                    "running": bool(thermometer.running),
                    "preview": bool(thermometer.preview_running),
                    "time": _json_number(thermometer.timestamp),
                    "resistance": _json_number(thermometer.resistance),
                    "temperature": _json_number(thermometer.temperature),
                    "points": list(self.data["thermometer"]["points"]),
                },
                "current": {
                    "running": bool(current.running),
                    "time": _json_number(current.timestamp),
                    "current": _json_number(current.current),
                    "voltage": _json_number(current.voltage),
                    "resistance": _json_number(current.resistance),
                    "points": list(self.data["current"]["points"]),
                },
                "combined": self.combined_running,
                "logs": list(self.logs[-100:]),
            }

    def resources(self):
        discovered = list(self.instrument_manager.list_resources())
        if self.instrument_manager.allow_mock:
            discovered = ["MOCK::2100", "MOCK::2611", "MOCK::6221"] + discovered
        return list(dict.fromkeys(discovered))

    def get_settings(self):
        settings = {}
        for key in sorted(self.editable_settings):
            value = self.setting_manager.load_setting(key)
            if key == "input_folder":
                configured = self.setting_manager.load_setting("input_files")
                value = str(_resolve_configured_folder(self.project_root, configured))
            elif key == "output_folder":
                configured = self.setting_manager.load_setting("selected_output_folder")
                if not configured:
                    configured = self.setting_manager.load_setting("output_files")
                value = str(_resolve_configured_folder(self.project_root, configured))
            elif key == "log_folder":
                configured = self.setting_manager.load_setting("log_files")
                value = str(_resolve_configured_folder(self.project_root, configured))
            if key in {"show_tooltip", "enable_digital_io"}:
                value = value == "True"
            settings[key] = value
        settings["input_path"] = settings["input_folder"]
        settings["output_path"] = settings["output_folder"]
        settings["log_path"] = settings["log_folder"]
        return settings

    def get_tooltips(self):
        configured_file = self.setting_manager.load_setting(UI.TOOLTIPS)
        if not isinstance(configured_file, str) or not configured_file:
            raise ValueError("Tooltip data file is not configured.")
        return load_tooltip_data(str(self.input_path / configured_file))

    def save_settings(self, updates):
        if not isinstance(updates, dict):
            raise ValueError("Settings must be sent as an object.")
        unknown = set(updates) - self.editable_settings
        if unknown:
            raise ValueError(f"Unsupported setting(s): {', '.join(sorted(unknown))}")

        for key, value in updates.items():
            setting_key = key
            if key == "input_folder":
                setting_key = "input_files"
            elif key == "output_folder":
                setting_key = "selected_output_folder"
            elif key == "log_folder":
                setting_key = "log_files"

            if key in {"max_points_to_plot", "max_queue_size", "avg_count", "cycles"}:
                value = _positive_int(value, key)
            elif key == "interval":
                value = _positive_float(value, key)
            elif key in {"show_tooltip", "enable_digital_io"}:
                if not isinstance(value, bool):
                    raise ValueError(f"{key} must be true or false.")
                value = "True" if value else "False"
            elif key == "wire_mode" and value not in {"2-wire", "4-wire"}:
                raise ValueError("wire_mode must be 2-wire or 4-wire.")
            elif key == "probe" and value not in self.probes:
                raise ValueError(f"Unknown thermoprobe: {value}.")
            elif key == "cycle_sequence":
                value = _validate_cycle_sequence(value)
            elif key == "selected_output_folder":
                if not isinstance(value, str) or not value.strip():
                    raise ValueError("Output folder must be a non-empty path.")
                value = str(_resolve_configured_folder(self.project_root, value.strip()))
                Path(value).mkdir(parents=True, exist_ok=True)
            elif key in {"input_folder", "output_folder", "log_folder"}:
                if not isinstance(value, str) or not value.strip():
                    raise ValueError(f"{key} must be a non-empty folder path.")
                value = str(_resolve_configured_folder(self.project_root, value.strip()))
                if key == "input_folder":
                    if not Path(value).is_dir():
                        raise ValueError("Input folder does not exist.")
                    if not (Path(value) / "thermoprobes.csv").is_file():
                        raise ValueError("Input folder must contain thermoprobes.csv.")
                else:
                    Path(value).mkdir(parents=True, exist_ok=True)
            self.setting_manager.save_setting(setting_key, value)
            if key == "max_points_to_plot":
                self.max_points_to_plot = value
        return self.get_settings()

    def start_current(self, visa_resource):
        if self.current_model.running:
            raise ValueError("The current-source measurement is already running.")
        if self.thermometer_model.running and self.thermometer_model.instrument_alias == "dmm2wire":
            raise ValueError("Stop the 2-wire thermometer measurement before starting the current cycle.")
        _require_resource(visa_resource)
        self.current_model.load_settings()
        self.current_model.connect_instrument(visa_resource)
        self.current_model.configure_device()
        self._clear_points("current")
        self.current_model.start_data_collection()

    def stop_current(self):
        if self.combined_running:
            self.stop_combined()
            return
        if self.thermometer_model.running and self.thermometer_model.instrument_alias == "dmm2wire":
            raise ValueError("The source is controlled by the active 2-wire measurement. Stop the thermometer instead.")
        if self.two_wire_source_active:
            self.stop_current_source()
            return
        self.current_model.stop_data_collection()

    def start_combined(self, current_resource, options):
        with self.lock:
            if self.combined_running:
                raise ValueError("The combined measurement is already running.")
            if self.current_model.running:
                raise ValueError("Stop the current-source measurement before starting a combined run.")
            if self.thermometer_model.running or self.thermometer_model.preview_running:
                raise ValueError("Stop the thermometer before starting a combined run.")

            self.combined_running = True
            try:
                self.start_current(current_resource)
                self.start_thermometer(options, cycle_source=True)
            except Exception:
                self.combined_running = False
                self._stop_thermometer()
                self.current_model.stop_data_collection()
                self.thermometer_model.set_start_with_cycle_app(False)
                raise

    def start_thermometer(self, options, preview=False, cycle_source=False):
        if self.thermometer_model.running or self.thermometer_model.preview_running:
            raise ValueError("The thermometer is already running.")
        visa_resource = options.get("visa_resource")
        _require_resource(visa_resource)

        probe_name = options.get("probe") or self.setting_manager.load_setting("probe")
        if probe_name not in self.probes:
            raise ValueError(f"Unknown thermoprobe: {probe_name}.")
        wire_mode = options.get("wire_mode") or self.setting_manager.load_setting("wire_mode")
        if wire_mode not in {"2-wire", "4-wire"}:
            raise ValueError("wire_mode must be 2-wire or 4-wire.")
        self.setting_manager.save_setting("probe", probe_name)
        self.setting_manager.save_setting("wire_mode", wire_mode)
        if options.get("interval") is not None:
            self.setting_manager.save_setting("interval", _positive_float(options["interval"], "interval"))
        if options.get("average_count") is not None:
            self.setting_manager.save_setting("avg_count", _positive_int(options["average_count"], "average_count"))

        if wire_mode == "2-wire":
            if cycle_source:
                if not self.current_model.running:
                    raise ValueError("The current cycle must be running for a combined 2-wire measurement.")
                self.thermometer_model.set_start_with_cycle_app(True)
            else:
                if self.current_model.running:
                    raise ValueError("Stop the current-source measurement before starting 2-wire mode.")
                source_resource = options.get("source_resource")
                _require_resource(source_resource, "A source VISA resource is required for 2-wire mode.")
                self.current_model.load_settings()
                self.current_model.connect_instrument(source_resource)
                self.current_model.configure_device()
                self.thermometer_model.set_start_with_cycle_app(True)
                self._clear_points("current")
        else:
            self.thermometer_model.set_start_with_cycle_app(False)

        self.thermometer_model.load_settings()
        self.thermometer_model.set_instrument_alias("dmm2wire" if wire_mode == "2-wire" else "dmm4wire")
        self.thermometer_model.set_probe_name(probe_name)
        probe = self.probes[probe_name]
        self.thermometer_model.set_R0_TCR((float(probe["R0"]), float(probe["TCR"])))
        self.thermometer_model.connect_instrument(visa_resource)
        if wire_mode == "2-wire" and not cycle_source:
            self.current_model.set_current_and_start(0.001)
            self.two_wire_source_active = True
        self._clear_points("thermometer")
        if preview:
            self.thermometer_model.start_data_preview()
        else:
            self.thermometer_model.start_data_collection()

    def stop_thermometer(self):
        if self.combined_running:
            self.stop_combined()
            return
        self._stop_thermometer()

    def stop_combined(self):
        if not self.combined_running:
            return
        self.combined_running = False
        self.current_model.stop_data_collection()
        self._stop_thermometer()

    def _stop_thermometer(self):
        self.thermometer_model.stop_data_collection()
        self.thermometer_model.stop_data_preview()
        if self.two_wire_source_active:
            self.stop_current_source()
        for data_logger in (
            self.thermometer_model.csv_data_logger,
            self.thermometer_model.csv_raw_data_logger,
        ):
            if data_logger.running:
                data_logger.stop()
        if self.thermometer_model.executor:
            self.thermometer_model.executor.shutdown(wait=False)

    def set_current_and_start(self, current):
        if not self.current_model.instrument_alias:
            raise RuntimeError("The source instrument is not connected.")
        self.current_model.configure_device()
        self.current_model.set_current_and_start(current)

    def choose_folder(self, key):
        if key not in {"input_folder", "output_folder", "log_folder"}:
            raise ValueError("Unsupported folder type.")
        if os.name == "posix" and not os.environ.get("DISPLAY") and not os.environ.get("WAYLAND_DISPLAY"):
            raise ValueError(
                "Native folder selection is unavailable in this headless session. Enter the folder path manually."
            )

        settings_key = {
            "input_folder": "input_folder",
            "output_folder": "output_folder",
            "log_folder": "log_folder",
        }[key]
        title = {
            "input_folder": "Select input folder",
            "output_folder": "Select output folder",
            "log_folder": "Select log folder",
        }[settings_key]

        initial = self.get_settings()[settings_key]
        try:
            completed = subprocess.run(
                ["zenity", "--file-selection", "--directory", f"--title={title}", f"--filename={initial}/"],
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
        except FileNotFoundError:
            raise ValueError(
                "Native folder selection is unavailable. Enter the folder path manually."
            )
        except subprocess.TimeoutExpired:
            raise ValueError("Folder selection timed out. Enter the folder path manually.")
        if completed.returncode != 0:
            return {"cancelled": True, "folder": initial}
        selected = completed.stdout.strip()
        if not selected:
            return {"cancelled": True, "folder": initial}
        return {"cancelled": False, "folder": str(Path(selected).resolve())}

    def get_current(self):
        return self.current_model.get_current()

    def stop_current_source(self):
        if self.current_model.running:
            self.current_model.stop_current()
        elif self.current_model.instrument_alias and self.instrument_manager.get_instrument(
            self.current_model.instrument_alias
        ):
            self.instrument_manager.disconnect(self.current_model.instrument_alias)
        self.two_wire_source_active = False


def _json_number(value):
    if value is None:
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def _positive_int(value, name):
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be a positive whole number.") from exc
    if number < 1:
        raise ValueError(f"{name} must be a positive whole number.")
    return number


def _positive_float(value, name):
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be a positive number.") from exc
    if not math.isfinite(number) or number <= 0:
        raise ValueError(f"{name} must be a positive number.")
    return number


def _validate_cycle_sequence(sequence):
    if not isinstance(sequence, list) or len(sequence) < 2:
        raise ValueError("Cycle sequence must include an offset and at least one current step.")
    normalized = []
    for index, step in enumerate(sequence):
        if not isinstance(step, dict):
            raise ValueError(f"Cycle step {index + 1} must be an object.")
        try:
            current = float(step["current"])
            duration = float(step["duration"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"Cycle step {index + 1} needs numeric current and duration values.") from exc
        if not math.isfinite(current) or not math.isfinite(duration) or duration <= 0:
            raise ValueError(f"Cycle step {index + 1} needs a finite current and positive duration.")
        digital_io = step.get("digital_io", "low")
        if digital_io != "low" and digital_io != "high":
            raise ValueError(f"Cycle step {index + 1} digital_io must be low or high.")
        normalized.append({
            "current": current,
            "duration": duration,
            "digital_io": digital_io,
        })
    return normalized


def _resolve_configured_folder(project_root, configured):
    normalized = str(configured).strip().replace("\\", "/")
    path = Path(normalized).expanduser()
    if not path.is_absolute():
        path = project_root / path
    return path.resolve()


def _require_resource(value, message="A VISA resource is required."):
    if not isinstance(value, str) or not value.strip() or value.startswith("No VISA"):
        raise ValueError(message)


def _compute_plot(file_bytes, options=None):
    options = options or {}
    try:
        frame = pd.read_csv(io.BytesIO(file_bytes))
    except Exception as exc:
        raise ValueError(f"Could not read the CSV file: {exc}") from exc
    required = {"Timestamp", "Temperature (Celsius)"}
    if not required.issubset(frame.columns):
        raise ValueError("CSV must include Timestamp and Temperature (Celsius) columns.")
    time_values = pd.to_numeric(frame["Timestamp"], errors="coerce")
    temperature = pd.to_numeric(frame["Temperature (Celsius)"], errors="coerce")
    valid = (
        time_values.notna()
        & temperature.notna()
        & np.isfinite(time_values.to_numpy(dtype=float))
        & np.isfinite(temperature.to_numpy(dtype=float))
    )
    time_values = time_values[valid].reset_index(drop=True)
    temperature = temperature[valid].reset_index(drop=True)
    if len(temperature) < 2:
        raise ValueError("CSV must contain at least two valid temperature samples.")
    if time_values.nunique() < 2:
        raise ValueError("CSV must contain at least two distinct timestamps.")

    try:
        degree = int(options.get("degree", 1))
    except (TypeError, ValueError) as exc:
        raise ValueError("degree must be between 0 and 5.") from exc
    if degree < 0 or degree > 5:
        raise ValueError("degree must be between 0 and 5.")
    if len(temperature) <= degree:
        raise ValueError(f"CSV needs at least {degree + 1} samples for polynomial degree {degree}.")
    window = _positive_int(options.get("smoothing_window", 10), "smoothing_window")
    min_distance = _positive_int(options.get("transition_min_distance", 10), "transition_min_distance")
    coeffs = np.polyfit(time_values, temperature, degree)
    drift = np.polyval(coeffs, time_values)
    compensated = temperature - drift + np.mean(temperature)
    smoothed = pd.Series(compensated).rolling(window=window, min_periods=1).mean()
    raw_transitions = np.where(np.diff(smoothed > np.mean(smoothed)))[0] + 1
    transitions = []
    for point in raw_transitions:
        if not transitions or point - transitions[-1] >= min_distance:
            transitions.append(int(point))
    if len(transitions) < 2:
        transitions = []

    amplitudes = []
    start_index = 0
    for index in range(len(transitions) - 1):
        segment = smoothed[start_index:transitions[index + 1]]
        if len(segment):
            amplitudes.append(float(segment.max() - segment.min()))
        start_index = transitions[index]
    average_amplitude = float(np.mean(amplitudes)) if amplitudes else None

    rising_times = []
    falling_times = []
    transition_marks = []
    if transitions:
        window_size = int(np.mean(np.diff(transitions)) // 2)
        for midpoint in transitions:
            segment_start = max(0, midpoint - window_size)
            segment_end = min(len(smoothed), midpoint + window_size)
            segment = smoothed.iloc[segment_start:segment_end].reset_index(drop=True)
            segment_time = time_values.iloc[segment_start:segment_end].reset_index(drop=True)
            if segment.empty:
                continue
            low, high = float(segment.min()), float(segment.max())
            low_10, high_90 = low + 0.1 * (high - low), low + 0.9 * (high - low)
            try:
                if segment.iloc[0] < segment.iloc[-1]:
                    t1 = float(segment_time[segment >= low_10].iloc[0])
                    t2 = float(segment_time[segment >= high_90].iloc[0])
                    rising_times.append(t2 - t1)
                    transition_marks.extend([t1, t2])
                else:
                    t1 = float(segment_time[segment <= high_90].iloc[0])
                    t2 = float(segment_time[segment <= low_10].iloc[0])
                    falling_times.append(t2 - t1)
                    transition_marks.extend([t1, t2])
            except IndexError:
                continue

    series = {
        "temperature": temperature.tolist(),
        "drift": np.asarray(drift).tolist(),
        "compensated": np.asarray(compensated).tolist(),
        "smoothed": smoothed.tolist(),
    }
    return {
        "time": time_values.tolist(),
        "series": series,
        "transitions": transitions,
        "transition_marks": transition_marks,
        "summary": {
            "average_amplitude": average_amplitude,
            "average_rise_time": float(np.mean(rising_times)) if rising_times else None,
            "average_fall_time": float(np.mean(falling_times)) if falling_times else None,
            "sample_count": len(temperature),
        },
    }


def _recalibrate_csv(file_bytes, filename, probe_name, probes):
    if probe_name not in probes:
        raise ValueError(f"Unknown thermoprobe: {probe_name}.")
    probe = probes[probe_name]
    r0, tcr = float(probe["R0"]), float(probe["TCR"])
    if r0 <= 0 or tcr <= 0:
        raise ValueError("The selected probe has invalid calibration values.")
    try:
        text = file_bytes.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames or "Resistance (Ohms)" not in reader.fieldnames:
            raise ValueError("CSV must include a Resistance (Ohms) column.")
        fieldnames = list(reader.fieldnames)
        if "Temperature (Celsius)" not in fieldnames:
            fieldnames.append("Temperature (Celsius)")
        output = io.StringIO(newline="")
        writer = csv.DictWriter(output, fieldnames=fieldnames)
        writer.writeheader()
        for row in reader:
            resistance = float(row["Resistance (Ohms)"])
            row["Temperature (Celsius)"] = (resistance / r0 - 1) / tcr
            writer.writerow(row)
    except (UnicodeDecodeError, csv.Error, TypeError, ValueError) as exc:
        if isinstance(exc, ValueError) and str(exc).startswith("CSV must"):
            raise
        raise ValueError(f"Could not convert resistance data: {exc}") from exc

    base, extension = os.path.splitext(os.path.basename(filename))
    parts = base.split("_")
    if len(parts) >= 4 and parts[0] == "log":
        parts.insert(1, probe_name)
        parts.insert(-2, "Temperature")
        output_name = "_".join(parts) + extension
    else:
        output_name = f"{probe_name}_{base}{extension}"
    return output_name, output.getvalue().encode("utf-8")


def _read_multipart(handler):
    content_type = handler.headers.get("Content-Type", "")
    if not content_type.lower().startswith("multipart/form-data"):
        raise ValueError("Expected a multipart form upload.")
    length = _content_length(handler)
    raw = handler.rfile.read(length)
    message = BytesParser(policy=policy.default).parsebytes(
        b"Content-Type: " + content_type.encode("ascii") + b"\r\nMIME-Version: 1.0\r\n\r\n" + raw
    )
    fields = {}
    uploads = []
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        filename = part.get_filename()
        payload = part.get_payload(decode=True) or b""
        if filename is not None:
            uploads.append({
                "field": name,
                "filename": os.path.basename(filename),
                "content": payload,
            })
        else:
            fields[name] = payload.decode("utf-8")
    return fields, uploads


def _content_length(handler):
    try:
        length = int(handler.headers.get("Content-Length", "0"))
    except ValueError as exc:
        raise ValueError("Invalid Content-Length.") from exc
    if length < 0 or length > MAX_UPLOAD_SIZE:
        raise ValueError(f"Request body exceeds the {MAX_UPLOAD_SIZE // (1024 * 1024)} MB limit.")
    return length


class AngularRequestHandler(BaseHTTPRequestHandler):
    bridge = None
    frontend_root = ROOT / "frontend" / "dist" / "thermometer-control" / "browser"

    def log_message(self, format_string, *args):
        logger.info("%s - %s", self.address_string(), format_string % args)

    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        try:
            if path == "/api/health":
                self._send_json(200, {"ok": True})
            elif path == "/api/status":
                self._send_json(200, self.bridge.status())
            elif path == "/api/resources":
                self._send_json(200, {"resources": self.bridge.resources()})
            elif path == "/api/probes":
                self._send_json(200, {"probes": self.bridge.probes})
            elif path == "/api/tooltips":
                self._send_json(200, self.bridge.get_tooltips())
            elif path == "/api/settings":
                self._send_json(200, self.bridge.get_settings())
            elif path.startswith("/api/"):
                self._send_json(404, {"error": "Not found."})
            else:
                self._serve_frontend(path)
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            logger.exception("GET %s failed", path)
            self._send_json(500, {"error": str(exc)})

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        try:
            if path in {"/api/thermometer/start", "/api/thermometer/preview"}:
                options = self._read_json()
                self.bridge.start_thermometer(options, preview=path.endswith("/preview"))
                self._send_json(200, {"ok": True, "status": self.bridge.status()})
            elif path == "/api/thermometer/stop":
                self.bridge.stop_thermometer()
                self._send_json(200, {"ok": True})
            elif path == "/api/current/start":
                self.bridge.start_current(self._read_json().get("visa_resource"))
                self._send_json(200, {"ok": True, "status": self.bridge.status()})
            elif path == "/api/current/stop":
                self.bridge.stop_current()
                self._send_json(200, {"ok": True})
            elif path == "/api/combined/start":
                body = self._read_json()
                self.bridge.start_combined(body.get("current_resource"), body.get("thermometer", {}))
                self._send_json(200, {"ok": True, "status": self.bridge.status()})
            elif path == "/api/combined/stop":
                self.bridge.stop_combined()
                self._send_json(200, {"ok": True, "status": self.bridge.status()})
            elif path == "/api/settings/choose-folder":
                body = self._read_json()
                result = self.bridge.choose_folder(body.get("key"))
                self._send_json(200, result)
            elif path in {"/api/plot", "/api/analyze", "/api/recalibrate"}:
                fields, uploads = _read_multipart(self)
                if path == "/api/plot":
                    upload = _one_upload(uploads)
                    self._send_json(200, _compute_plot(upload["content"], fields))
                elif path == "/api/analyze":
                    if not uploads:
                        raise ValueError("Choose one or more CSV files to analyze.")
                    results = []
                    for upload in uploads:
                        plot = _compute_plot(upload["content"])
                        results.append({
                            "filename": upload["filename"],
                            **plot["summary"],
                        })
                    self._send_json(200, {"results": results})
                else:
                    upload = _one_upload(uploads)
                    output_name, output_bytes = _recalibrate_csv(
                        upload["content"], upload["filename"], fields.get("probe", ""), self.bridge.probes
                    )
                    self._send_file(output_name, output_bytes, "text/csv; charset=utf-8")
            else:
                self._send_json(404, {"error": "Not found."})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            logger.exception("POST %s failed", path)
            self._send_json(500, {"error": str(exc)})

    def do_PUT(self):
        if urllib.parse.urlsplit(self.path).path != "/api/settings":
            self._send_json(404, {"error": "Not found."})
            return
        try:
            self._send_json(200, self.bridge.save_settings(self._read_json()))
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            logger.exception("Saving settings failed")
            self._send_json(500, {"error": str(exc)})

    def _read_json(self):
        length = _content_length(self)
        try:
            value = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("Request body must be valid JSON.") from exc
        if not isinstance(value, dict):
            raise ValueError("Request body must be a JSON object.")
        return value

    def _send_json(self, status, value):
        body = json.dumps(value, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, filename, body, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header(
            "Content-Disposition",
            f'attachment; filename="{urllib.parse.quote(filename)}"',
        )
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _serve_frontend(self, path):
        root = self.frontend_root.resolve()
        if not root.is_dir():
            self._send_json(503, {
                "error": "Angular assets are not built. Run `npm install` and `npm run build` in frontend/ first."
            })
            return
        relative = urllib.parse.unquote(path).lstrip("/") or "index.html"
        target = (root / relative).resolve()
        try:
            target.relative_to(root)
        except ValueError:
            self._send_json(404, {"error": "Not found."})
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            target = root / "index.html"
        if not target.is_file():
            self._send_json(404, {"error": "Not found."})
            return
        body = target.read_bytes()
        content_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if content_type.startswith("text/") or content_type in {"application/javascript", "application/json"}:
            content_type += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def _one_upload(uploads):
    if len(uploads) != 1:
        raise ValueError("Choose exactly one CSV file.")
    upload = uploads[0]
    if not upload["filename"].lower().endswith(".csv"):
        raise ValueError("Only CSV files are supported.")
    return upload


def serve(host="127.0.0.1", port=8765, open_browser=True):
    bridge = AngularBridge()
    handler = type("BoundAngularRequestHandler", (AngularRequestHandler,), {"bridge": bridge})
    server = ThreadingHTTPServer((host, port), handler)
    address = f"http://{host}:{server.server_port}/"
    print(f"Thermometer Control is available at {address}")
    if open_browser:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Thermometer Control...")
    finally:
        bridge.stop_thermometer()
        bridge.stop_current()
        bridge.instrument_manager.disconnect_all()
        server.server_close()


if __name__ == "__main__":
    serve()
