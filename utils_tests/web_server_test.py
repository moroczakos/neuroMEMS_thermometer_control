import csv
import io
import shutil
from types import SimpleNamespace

import pytest

from web_server import (
    AngularBridge,
    _compute_plot,
    _read_multipart,
    _recalibrate_csv,
    _validate_cycle_sequence,
)


def test_compute_plot_returns_compensated_series_and_summary():
    csv_data = (
        b"Timestamp,Temperature (Celsius)\n"
        b"0,20\n1,22\n2,20\n3,22\n4,20\n5,22\n6,20\n7,22\n"
    )

    result = _compute_plot(
        csv_data,
        {"degree": 0, "smoothing_window": 1, "transition_min_distance": 1},
    )

    assert result["summary"]["sample_count"] == 8
    assert len(result["series"]["compensated"]) == 8
    assert result["summary"]["average_amplitude"] is not None
    assert result["transitions"]


def test_compute_plot_rejects_csv_without_required_columns():
    with pytest.raises(ValueError, match="Timestamp and Temperature"):
        _compute_plot(b"Time,Temp\n0,20\n1,21\n")


def test_multipart_csv_upload_parses_plot_options_and_file():
    boundary = "local-form-boundary"
    payload = (
        f"--{boundary}\r\n"
        'Content-Disposition: form-data; name="degree"\r\n\r\n'
        "0\r\n"
        f"--{boundary}\r\n"
        'Content-Disposition: form-data; name="file"; filename="temperature.csv"\r\n'
        "Content-Type: text/csv\r\n\r\n"
        "Timestamp,Temperature (Celsius)\n0,20\n1,21\n"
        f"\r\n--{boundary}--\r\n"
    ).encode()
    request = SimpleNamespace(
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Content-Length": str(len(payload)),
        },
        rfile=io.BytesIO(payload),
    )

    fields, uploads = _read_multipart(request)

    assert fields == {"degree": "0"}
    assert uploads[0]["filename"] == "temperature.csv"
    assert _compute_plot(uploads[0]["content"], fields)["summary"]["sample_count"] == 2


def test_recalibrate_csv_preserves_columns_and_adds_temperature():
    probes = {"TE10": {"R0": 345.1211, "TCR": 0.0022}}
    data = b"Timestamp,Resistance (Ohms)\n0,345.1211\n"

    filename, converted = _recalibrate_csv(
        data,
        "log_Resistance_20260930_163657.csv",
        "TE10",
        probes,
    )
    rows = list(csv.DictReader(io.StringIO(converted.decode("utf-8"))))

    assert filename == "log_TE10_Resistance_Temperature_20260930_163657.csv"
    assert rows[0]["Timestamp"] == "0"
    assert float(rows[0]["Temperature (Celsius)"]) == pytest.approx(0)


def test_recalibrate_csv_rejects_unknown_probe():
    with pytest.raises(ValueError, match="Unknown thermoprobe"):
        _recalibrate_csv(
            b"Resistance (Ohms)\n345\n",
            "resistance.csv",
            "missing",
            {},
        )


def test_cycle_sequence_validation_requires_positive_durations():
    with pytest.raises(ValueError, match="positive duration"):
        _validate_cycle_sequence([
            {"current": 0.0, "duration": 1.0, "digital_io": "low"},
            {"current": 0.1, "duration": 0.0, "digital_io": "high"},
        ])


def test_bridge_settings_persist_cycle_program_and_boolean_values(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)
    cycle_sequence = [
        {"current": 0, "duration": 2, "digital_io": "low"},
        {"current": 0.001, "duration": 3, "digital_io": "high"},
    ]

    updated = bridge.save_settings({
        "show_tooltip": False,
        "cycle_sequence": cycle_sequence,
    })

    assert updated["show_tooltip"] is False
    assert updated["cycle_sequence"] == cycle_sequence


def test_bridge_loads_tooltips_from_configured_file(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)

    tooltips = bridge.get_tooltips()

    assert tooltips["thermometer_start_btn"].startswith("Start the 'Thermometer app'")


def test_thermometer_preview_samples_are_not_added_to_plot_history(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)

    bridge.record_update("thermometer", (False, True, 1.0, 100.0, 20.0))

    assert bridge.data["thermometer"]["points"] == []


def test_bridge_settings_persist_input_output_and_log_folders(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)
    input_folder = tmp_path / "custom_input"
    output_folder = tmp_path / "custom_output"
    log_folder = tmp_path / "custom_logs"
    shutil.copytree("input_files", input_folder)

    updated = bridge.save_settings({
        "input_folder": str(input_folder),
        "output_folder": str(output_folder),
        "log_folder": str(log_folder),
    })

    assert updated["input_folder"] == str(input_folder.resolve())
    assert updated["output_folder"] == str(output_folder.resolve())
    assert updated["log_folder"] == str(log_folder.resolve())
    assert output_folder.is_dir()
    assert log_folder.is_dir()


def test_start_current_clears_previous_telemetry_points(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)
    bridge.data["current"]["points"].append({"time": 1, "current": 0.001})
    points_at_start = []
    bridge.current_model = SimpleNamespace(
        running=False,
        load_settings=lambda: None,
        connect_instrument=lambda _resource: None,
        configure_device=lambda: None,
        start_data_collection=lambda: points_at_start.extend(bridge.data["current"]["points"]),
    )
    bridge.thermometer_model = SimpleNamespace(running=False, instrument_alias=None)

    bridge.start_current("MOCK::2611")

    assert points_at_start == []


def test_start_thermometer_clears_previous_telemetry_points(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)
    bridge.data["thermometer"]["points"].append({"time": 1, "temperature": 20})
    points_at_start = []
    bridge.current_model = SimpleNamespace(running=False)
    bridge.thermometer_model = SimpleNamespace(
        running=False,
        preview_running=False,
        set_start_with_cycle_app=lambda _value: None,
        load_settings=lambda: None,
        set_instrument_alias=lambda _alias: None,
        set_probe_name=lambda _probe: None,
        set_R0_TCR=lambda _values: None,
        connect_instrument=lambda _resource: None,
        start_data_collection=lambda: points_at_start.extend(bridge.data["thermometer"]["points"]),
    )

    bridge.start_thermometer({
        "visa_resource": "MOCK::2100",
        "probe": "TE10",
        "wire_mode": "4-wire",
    })

    assert points_at_start == []


def test_start_two_wire_thermometer_clears_current_telemetry(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)
    bridge.data["current"]["points"].append({"time": 1, "current": 0.001})
    points_when_source_starts = []
    bridge.current_model = SimpleNamespace(
        running=False,
        load_settings=lambda: None,
        connect_instrument=lambda _resource: None,
        configure_device=lambda: None,
        set_current_and_start=lambda _current: points_when_source_starts.extend(
            bridge.data["current"]["points"]
        ),
    )
    bridge.thermometer_model = SimpleNamespace(
        running=False,
        preview_running=False,
        set_start_with_cycle_app=lambda _value: None,
        load_settings=lambda: None,
        set_instrument_alias=lambda _alias: None,
        set_probe_name=lambda _probe: None,
        set_R0_TCR=lambda _values: None,
        connect_instrument=lambda _resource: None,
        start_data_collection=lambda: None,
    )

    bridge.start_thermometer({
        "visa_resource": "MOCK::2100",
        "source_resource": "MOCK::2611",
        "probe": "TE10",
        "wire_mode": "2-wire",
    })

    assert points_when_source_starts == []


def test_combined_run_starts_current_cycle_before_resistance_measurement(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)
    bridge.current_model = SimpleNamespace(running=False)
    bridge.thermometer_model = SimpleNamespace(running=False, preview_running=False)
    calls = []

    def start_current(resource):
        calls.append(("current", resource))
        bridge.current_model.running = True

    def start_thermometer(options, preview=False, cycle_source=False):
        calls.append(("thermometer", cycle_source))

    bridge.start_current = start_current
    bridge.start_thermometer = start_thermometer

    bridge.start_combined("MOCK::2611", {"wire_mode": "2-wire"})

    assert calls == [("current", "MOCK::2611"), ("thermometer", True)]
    assert bridge.combined_running


def test_combined_start_failure_stops_current_cycle(tmp_path):
    shutil.copytree("input_files", tmp_path / "input_files")
    bridge = AngularBridge(tmp_path)
    bridge.current_model = SimpleNamespace(running=False, stop_data_collection=lambda: calls.append("stop-current"))
    bridge.thermometer_model = SimpleNamespace(
        running=False,
        preview_running=False,
        set_start_with_cycle_app=lambda value: None,
    )
    calls = []

    def start_current(_resource):
        bridge.current_model.running = True

    def start_thermometer(_options, cycle_source=False):
        raise RuntimeError("DMM connection failed")

    bridge.start_current = start_current
    bridge.start_thermometer = start_thermometer
    bridge._stop_thermometer = lambda: calls.append("stop-thermometer")

    with pytest.raises(RuntimeError, match="DMM connection failed"):
        bridge.start_combined("MOCK::2611", {"wire_mode": "2-wire"})

    assert calls == ["stop-thermometer", "stop-current"]
    assert not bridge.combined_running
