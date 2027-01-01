(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // apps/live-viewer/src/core/event-emitter.ts
  var EventEmitter = class {
    constructor() {
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
    }
    /** Subscribe a listener. Returns an unsubscribe function. */
    on(listener) {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    }
    /** Invoke all listeners with the given arguments. */
    emit(...args) {
      for (const listener of this.listeners) {
        listener(...args);
      }
    }
    /** Remove all listeners. */
    clear() {
      this.listeners.clear();
    }
    /** Number of active listeners. */
    get size() {
      return this.listeners.size;
    }
  };

  // apps/live-viewer/src/core/crc32.ts
  var TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i;
    for (let j = 0; j < 8; j++) {
      crc = crc & 1 ? crc >>> 1 ^ 3988292384 : crc >>> 1;
    }
    TABLE[i] = crc;
  }

  // apps/live-viewer/src/analysis/fault-engine.ts
  var FaultDetectionEngine = class {
    constructor(detectors = []) {
      __publicField(this, "detectors", /* @__PURE__ */ new Map());
      __publicField(this, "activeFaults", /* @__PURE__ */ new Map());
      __publicField(this, "eventEmitter", new EventEmitter());
      __publicField(this, "errorEmitter", new EventEmitter());
      __publicField(this, "nextFaultId", 1);
      for (const detector of detectors) {
        this.registerDetector(detector);
      }
    }
    /** Register a detector. IDs must be non-empty and unique. */
    registerDetector(detector) {
      const id = detector.id.trim();
      if (!id) throw new Error("Detector ID cannot be empty");
      if (this.detectors.has(id)) {
        throw new Error(`Detector ID already registered: ${id}`);
      }
      this.detectors.set(id, detector);
    }
    /**
     * Process one sample and return the events emitted for it.
     * Invalid timestamps are ignored. Non-finite signal values are removed
     * before detectors receive the sample.
     */
    processSample(sample) {
      if (!Number.isFinite(sample.timestampMs) || sample.timestampMs < 0) {
        return [];
      }
      const safeSample = sanitizeSample(sample);
      const emitted = [];
      for (const [detectorId, detector] of this.detectors) {
        let findings;
        try {
          findings = detector.evaluate(safeSample);
        } catch (error) {
          this.errorEmitter.emit({
            detectorId,
            timestampMs: safeSample.timestampMs,
            error
          });
          continue;
        }
        if (!Array.isArray(findings)) continue;
        for (const finding of findings) {
          const event = this.applyFinding(detectorId, finding, safeSample.timestampMs);
          if (!event) continue;
          emitted.push(event);
          this.eventEmitter.emit(event);
        }
      }
      return emitted;
    }
    /** Subscribe to created, updated, and cleared fault events. */
    onFaultEvent(callback) {
      return this.eventEmitter.on(callback);
    }
    /** Subscribe to detector failures without stopping other detectors. */
    onDetectorError(callback) {
      return this.errorEmitter.on(callback);
    }
    /** Return immutable copies of the currently active faults. */
    getActiveFaults() {
      return Array.from(this.activeFaults.values(), cloneFault);
    }
    /** Reset all detector and active-fault state for a new flight or log. */
    reset() {
      this.activeFaults.clear();
      this.nextFaultId = 1;
      for (const [detectorId, detector] of this.detectors) {
        try {
          detector.reset();
        } catch (error) {
          this.errorEmitter.emit({ detectorId, timestampMs: 0, error });
        }
      }
    }
    /** Remove subscribers and all session state. */
    dispose() {
      this.reset();
      this.eventEmitter.clear();
      this.errorEmitter.clear();
    }
    applyFinding(detectorId, finding, timestampMs) {
      if (!isValidKey(finding.key)) return null;
      const lookupKey = `${detectorId}:${finding.key}`;
      if (finding.status === "cleared") {
        const active = this.activeFaults.get(lookupKey);
        if (!active) return null;
        const cleared = {
          ...active,
          state: "cleared",
          updatedAtMs: timestampMs,
          clearedAtMs: timestampMs
        };
        this.activeFaults.delete(lookupKey);
        return { type: "cleared", fault: cloneFault(cleared) };
      }
      if (!isValidActiveFinding(finding)) return null;
      const existing = this.activeFaults.get(lookupKey);
      if (existing) {
        const updated = buildFaultRecord(
          finding,
          detectorId,
          existing.id,
          existing.startedAtMs,
          timestampMs
        );
        this.activeFaults.set(lookupKey, updated);
        return { type: "updated", fault: cloneFault(updated) };
      }
      const created = buildFaultRecord(
        finding,
        detectorId,
        `fault-${this.nextFaultId++}`,
        timestampMs,
        timestampMs
      );
      this.activeFaults.set(lookupKey, created);
      return { type: "created", fault: cloneFault(created) };
    }
  };
  function sanitizeSample(sample) {
    const values = {};
    const units = {};
    const textValues = {};
    const availability = {};
    const qualityFlags = {};
    for (const [key, value] of Object.entries(sample.values ?? {})) {
      if (key && typeof value === "number" && Number.isFinite(value)) {
        values[key] = value;
        const unit = sample.units?.[key];
        if (typeof unit === "string" && unit.length > 0) units[key] = unit;
      }
    }
    for (const [key, value] of Object.entries(sample.textValues ?? {})) {
      if (key && typeof value === "string" && value.length > 0) textValues[key] = value;
    }
    for (const [key, available] of Object.entries(sample.availability ?? {})) {
      if (key && typeof available === "boolean") availability[key] = available;
    }
    for (const [key, flags] of Object.entries(sample.qualityFlags ?? {})) {
      if (key && Array.isArray(flags)) qualityFlags[key] = [...flags];
    }
    return {
      ...sample,
      values,
      ...Object.keys(units).length > 0 ? { units } : { units: void 0 },
      ...Object.keys(textValues).length > 0 ? { textValues } : { textValues: void 0 },
      ...Object.keys(availability).length > 0 ? { availability } : { availability: void 0 },
      ...Object.keys(qualityFlags).length > 0 ? { qualityFlags } : { qualityFlags: void 0 }
    };
  }
  function isValidKey(key) {
    return typeof key === "string" && key.trim().length > 0;
  }
  function isValidActiveFinding(finding) {
    return finding.faultType.trim().length > 0 && finding.message.trim().length > 0 && finding.suggestedAction.trim().length > 0 && Number.isFinite(finding.confidence) && Array.isArray(finding.evidence);
  }
  function buildFaultRecord(finding, detectorId, id, startedAtMs, updatedAtMs) {
    return {
      id,
      key: finding.key,
      detectorId,
      faultType: finding.faultType,
      severity: finding.severity,
      state: "active",
      confidence: Math.max(0, Math.min(1, finding.confidence)),
      message: finding.message,
      evidence: sanitizeEvidence(finding.evidence),
      suggestedAction: finding.suggestedAction,
      startedAtMs,
      updatedAtMs
    };
  }
  function sanitizeEvidence(evidence) {
    return evidence.filter((item) => typeof item.signal === "string" && item.signal.length > 0 && typeof item.description === "string" && Number.isFinite(item.value) && (item.threshold === void 0 || Number.isFinite(item.threshold))).map((item) => ({ ...item }));
  }
  function cloneFault(fault) {
    return {
      ...fault,
      evidence: fault.evidence.map((item) => ({ ...item }))
    };
  }

  // apps/live-viewer/src/analysis/battery-limits.ts
  function batteryLimitValues(parameter, value) {
    const match = /^BATT([2-9]?)_(LOW|CRT)_VOLT$/.exec(parameter.replace(/\0/g, "").trim().toUpperCase());
    if (!match || value === void 0 || !Number.isFinite(value) || value < 0) return void 0;
    return {
      [match[2] === "LOW" ? "battery.low_limit_v" : "battery.critical_limit_v"]: value,
      ...match[1] ? { "battery.index": Number(match[1]) - 1 } : {}
    };
  }

  // apps/live-viewer/src/analysis/telemetry-normalizer.ts
  var DEG_TO_RAD = Math.PI / 180;

  // apps/live-viewer/src/analysis/detectors/condition-latch.ts
  var ConditionLatch = class {
    constructor() {
      __publicField(this, "active", false);
      __publicField(this, "badSinceMs");
      __publicField(this, "goodSinceMs");
    }
    update(isBad, timestampMs, activationDelayMs, recoveryDelayMs) {
      let activated = false;
      let cleared = false;
      if (isBad) {
        this.goodSinceMs = void 0;
        this.badSinceMs ?? (this.badSinceMs = timestampMs);
        if (!this.active && timestampMs - this.badSinceMs >= activationDelayMs) {
          this.active = true;
          activated = true;
        }
      } else {
        this.badSinceMs = void 0;
        this.goodSinceMs ?? (this.goodSinceMs = timestampMs);
        if (this.active && timestampMs - this.goodSinceMs >= recoveryDelayMs) {
          this.active = false;
          cleared = true;
        }
      }
      return { active: this.active, breaching: this.active && isBad, activated, cleared };
    }
    reset() {
      this.active = false;
      this.badSinceMs = void 0;
      this.goodSinceMs = void 0;
    }
  };

  // apps/live-viewer/src/analysis/detectors/config.ts
  var DEFAULT_BATTERY_DETECTOR_CONFIG = {
    activationDelayMs: 3e3,
    recoveryDelayMs: 5e3,
    warningCellV: 3.5,
    criticalCellV: 3.3,
    rapidDropVPerSecond: 0.15,
    rapidDropWindowMs: 1e4,
    rapidDropSmoothingMs: 2e3,
    rapidDropCurrentRiseA: 3
  };
  var DEFAULT_GPS_DETECTOR_CONFIG = {
    activationDelayMs: 3e3,
    recoveryDelayMs: 5e3,
    minimumFixType: 3,
    minimumSatellites: 6,
    maximumHdop: 2.5
  };
  var DEFAULT_COMMUNICATION_DETECTOR_CONFIG = {
    activationDelayMs: 0,
    recoveryDelayMs: 2e3,
    heartbeatTimeoutMs: 5e3,
    telemetryTimeoutMs: 3e3
  };
  var DEFAULT_VIBRATION_DETECTOR_CONFIG = {
    activationDelayMs: 2e3,
    recoveryDelayMs: 4e3,
    warningMps2: 30,
    criticalMps2: 60
  };
  var DEFAULT_ATTITUDE_DETECTOR_CONFIG = {
    activationDelayMs: 2e3,
    recoveryDelayMs: 3e3,
    warningErrorRad: 20 * Math.PI / 180,
    criticalErrorRad: 35 * Math.PI / 180
  };
  var DEFAULT_ALTITUDE_LOSS_DETECTOR_CONFIG = {
    activationDelayMs: 2e3,
    recoveryDelayMs: 3e3,
    minimumThrottlePct: 70,
    warningDescentMps: 1.5,
    criticalDescentMps: 3
  };
  var DEFAULT_EKF_DETECTOR_CONFIG = {
    activationDelayMs: 2e3,
    recoveryDelayMs: 4e3,
    warningVariance: 1,
    criticalVariance: 2
  };
  var DEFAULT_SENSOR_STALENESS_DETECTOR_CONFIG = {
    activationDelayMs: 0,
    recoveryDelayMs: 2e3,
    missingTimeoutMs: 2e3,
    frozenTimeoutMs: 5e3,
    changeEpsilonRad: 1e-5
  };
  var DEFAULT_MOTOR_IMBALANCE_DETECTOR_CONFIG = {
    activationDelayMs: 2e3,
    recoveryDelayMs: 4e3,
    warningDeviationRatio: 0.25,
    criticalDeviationRatio: 0.4,
    minimumMeanRpm: 500
  };
  var DEFAULT_TEMPERATURE_DETECTOR_CONFIG = {
    activationDelayMs: 3e3,
    recoveryDelayMs: 5e3,
    imuWarningC: 80,
    imuCriticalC: 90,
    batteryWarningC: 55,
    batteryCriticalC: 65,
    escWarningC: 90,
    escCriticalC: 110
  };
  var DEFAULT_STATUS_TEXT_DETECTOR_CONFIG = {
    activeDurationMs: 15e3
  };

  // apps/live-viewer/src/analysis/detectors/battery-detector.ts
  var PACK_CELLS = [3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24];
  var MAX_CELL_V = 4.36;
  var MIN_PLAUSIBLE_LIMIT_CELL_V = 2.7;
  var MAX_PLAUSIBLE_LIMIT_CELL_V = 4.2;
  var MIN_PACK_V = 2;
  var BatteryFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "battery");
      __publicField(this, "packs", /* @__PURE__ */ new Map());
      __publicField(this, "config");
      this.config = { ...DEFAULT_BATTERY_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const index = sample.values["battery.index"] ?? 0;
      let pack = this.packs.get(index);
      if (!pack) this.packs.set(index, pack = new BatteryPack(this.config));
      const findings = pack.evaluate(sample);
      if (index === 0) return findings;
      return findings.map((finding) => finding.status === "cleared" ? { ...finding, key: `${finding.key}-${index + 1}` } : {
        ...finding,
        key: `${finding.key}-${index + 1}`,
        message: `Battery ${index + 1}: ${finding.message}`,
        evidence: finding.evidence.map((item) => ({ ...item, description: `Battery ${index + 1}. ${item.description}` }))
      });
    }
    reset() {
      this.packs.clear();
    }
  };
  var BatteryPack = class {
    constructor(config) {
      __publicField(this, "config", config);
      __publicField(this, "voltageLatch", new ConditionLatch());
      __publicField(this, "dropLatch", new ConditionLatch());
      /** Raw samples from the last smoothing interval. */
      __publicField(this, "recent", []);
      /** Smoothed values over the drop window. */
      __publicField(this, "smoothed", []);
      /** Highest smoothed voltage seen; one noisy reading must not change the estimated cell count. */
      __publicField(this, "peakV", 0);
      __publicField(this, "aircraftLowV");
      __publicField(this, "aircraftCriticalV");
    }
    evaluate(sample) {
      this.aircraftLowV = sample.values["battery.low_limit_v"] ?? this.aircraftLowV;
      this.aircraftCriticalV = sample.values["battery.critical_limit_v"] ?? this.aircraftCriticalV;
      const voltageV = sample.values["battery.voltage_v"];
      if (voltageV === void 0 || !(voltageV > 0) || this.peakV === 0 && voltageV < MIN_PACK_V) return [];
      const rawCurrentA = sample.values["battery.current_a"];
      const currentA = rawCurrentA !== void 0 && rawCurrentA >= 0 ? rawCurrentA : void 0;
      const drop = this.recordAndCalculateDrop(sample.timestampMs, voltageV, currentA);
      this.peakV = Math.max(this.peakV, this.smoothed.at(-1).voltageV);
      const limits = this.limits();
      const findings = [];
      const voltageState = this.voltageLatch.update(
        voltageV <= limits.warningV,
        sample.timestampMs,
        this.config.activationDelayMs,
        this.config.recoveryDelayMs
      );
      if (voltageState.cleared) findings.push({ status: "cleared", key: "low-voltage" });
      if (voltageState.breaching) {
        const critical = voltageV <= limits.criticalV;
        const threshold = critical ? limits.criticalV : limits.warningV;
        findings.push({
          status: "active",
          key: "low-voltage",
          faultType: critical ? "BATTERY_VOLTAGE_CRITICAL" : "BATTERY_VOLTAGE_LOW",
          severity: critical ? "critical" : "warning",
          confidence: critical ? 0.98 : 0.92,
          message: critical ? "Battery voltage is critically low" : "Battery voltage is low",
          evidence: [{
            signal: "battery.voltage_v",
            value: voltageV,
            unit: "V",
            threshold,
            description: limits.source
          }],
          suggestedAction: critical ? "Land immediately in the nearest safe area" : "Prepare to land and monitor battery voltage"
        });
      }
      if (drop !== void 0) {
        const dropRate = drop.rateVPerSecond;
        const loadSag = drop.currentRiseA !== void 0 && drop.currentRiseA >= this.config.rapidDropCurrentRiseA;
        const dropState = this.dropLatch.update(
          dropRate >= this.config.rapidDropVPerSecond && !loadSag,
          sample.timestampMs,
          this.config.activationDelayMs,
          this.config.recoveryDelayMs
        );
        if (dropState.cleared) findings.push({ status: "cleared", key: "rapid-drop" });
        if (dropState.breaching) findings.push({
          status: "active",
          key: "rapid-drop",
          faultType: "BATTERY_VOLTAGE_RAPID_DROP",
          severity: "warning",
          confidence: 0.88,
          message: "Battery voltage is falling unusually fast",
          evidence: [{
            signal: "battery.voltage_drop_v_per_s",
            value: dropRate,
            unit: "V/s",
            threshold: this.config.rapidDropVPerSecond,
            description: "Observed voltage drop rate exceeds the configured limit"
          }],
          suggestedAction: "Reduce power demand and land as soon as safely possible"
        });
      }
      return findings;
    }
    /** The aircraft's own low-battery settings when known, otherwise an estimate from the cell count. */
    limits() {
      const { warningCellV, criticalCellV } = this.config;
      const cells = PACK_CELLS.find((count) => this.peakV <= count * MAX_CELL_V) ?? Math.ceil(this.peakV / MAX_CELL_V);
      const plausible = (limitV) => limitV !== void 0 && limitV >= cells * MIN_PLAUSIBLE_LIMIT_CELL_V && limitV < cells * MAX_PLAUSIBLE_LIMIT_CELL_V ? limitV : void 0;
      const low = plausible(this.aircraftLowV);
      const critical = plausible(this.aircraftCriticalV);
      const ratio2 = criticalCellV / warningCellV;
      if (low !== void 0 || critical !== void 0) {
        return {
          warningV: low ?? roundV(critical / ratio2),
          criticalV: critical ?? roundV(low * ratio2),
          source: "Limit set on the aircraft (BATT_LOW_VOLT, BATT_CRT_VOLT)"
        };
      }
      return {
        warningV: roundV(cells * warningCellV),
        criticalV: roundV(cells * criticalCellV),
        source: `Limit estimated for a ${cells}-cell battery. Load the aircraft parameters to use its own limit`
      };
    }
    /**
     * Drop rate of the smoothed voltage over the drop window, and how much the
     * smoothed current rose over the same span (undefined without current data).
     */
    recordAndCalculateDrop(timestampMs, voltageV, currentA) {
      const last = this.recent.at(-1);
      if (last && timestampMs <= last.timestampMs) return void 0;
      this.recent.push({ timestampMs, voltageV, currentA });
      const smoothingCutoff = timestampMs - this.config.rapidDropSmoothingMs;
      while (this.recent[0].timestampMs < smoothingCutoff) this.recent.shift();
      const currents = this.recent.flatMap((point) => point.currentA === void 0 ? [] : [point.currentA]);
      this.smoothed.push({
        timestampMs,
        voltageV: this.recent.reduce((sum, point) => sum + point.voltageV, 0) / this.recent.length,
        currentA: currents.length ? currents.reduce((sum, value) => sum + value, 0) / currents.length : void 0
      });
      const cutoff = timestampMs - this.config.rapidDropWindowMs;
      while (this.smoothed.length > 1 && this.smoothed[1].timestampMs <= cutoff) this.smoothed.shift();
      const first = this.smoothed[0];
      const now = this.smoothed.at(-1);
      const elapsedSeconds = (timestampMs - first.timestampMs) / 1e3;
      if (elapsedSeconds * 1e3 < this.config.rapidDropSmoothingMs) return void 0;
      return {
        rateVPerSecond: Math.max(0, (first.voltageV - now.voltageV) / elapsedSeconds),
        currentRiseA: first.currentA !== void 0 && now.currentA !== void 0 ? now.currentA - first.currentA : void 0
      };
    }
  };
  function roundV(value) {
    return Number(value.toFixed(2));
  }

  // apps/live-viewer/src/analysis/detectors/gps-detector.ts
  var GpsFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "gps");
      __publicField(this, "latches", {
        fix: new ConditionLatch(),
        satellites: new ConditionLatch(),
        accuracy: new ConditionLatch()
      });
      __publicField(this, "config");
      this.config = { ...DEFAULT_GPS_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const findings = [];
      const fixType = sample.values["gps.fix_type"];
      if (fixType !== void 0) {
        this.evaluateCondition(findings, "fix", fixType < this.config.minimumFixType, sample.timestampMs, () => ({
          status: "active",
          key: "fix",
          faultType: "GPS_FIX_INVALID",
          severity: "warning",
          confidence: 0.96,
          message: "GPS does not have a valid 3D fix",
          evidence: [{ signal: "gps.fix_type", value: fixType, unit: "enum", threshold: this.config.minimumFixType, description: "GPS fix type is below the configured minimum" }],
          suggestedAction: "Hold position if safe and wait for a stable GPS fix"
        }));
      }
      const satellites = sample.values["gps.satellites"];
      if (satellites !== void 0) {
        this.evaluateCondition(findings, "satellites", satellites < this.config.minimumSatellites, sample.timestampMs, () => ({
          status: "active",
          key: "satellites",
          faultType: "GPS_SATELLITES_LOW",
          severity: "caution",
          confidence: 0.9,
          message: "GPS satellite count is low",
          evidence: [{ signal: "gps.satellites", value: satellites, unit: "count", threshold: this.config.minimumSatellites, description: "Visible satellite count is below the configured minimum" }],
          suggestedAction: "Avoid GPS-dependent manoeuvres until satellite reception improves"
        }));
      }
      const hdop = sample.values["gps.hdop"];
      if (hdop !== void 0) {
        this.evaluateCondition(findings, "accuracy", hdop > this.config.maximumHdop, sample.timestampMs, () => ({
          status: "active",
          key: "accuracy",
          faultType: "GPS_ACCURACY_POOR",
          severity: "caution",
          confidence: 0.88,
          message: "GPS horizontal accuracy is poor",
          evidence: [{ signal: "gps.hdop", value: hdop, unit: "ratio", threshold: this.config.maximumHdop, description: "HDOP exceeds the configured maximum" }],
          suggestedAction: "Maintain a safe flight mode and wait for GPS accuracy to improve"
        }));
      }
      return findings;
    }
    reset() {
      Object.values(this.latches).forEach((latch) => latch.reset());
    }
    evaluateCondition(findings, key, isBad, timestampMs, activeFinding) {
      const state = this.latches[key].update(isBad, timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
      if (state.cleared) findings.push({ status: "cleared", key });
      if (state.breaching) findings.push(activeFinding());
    }
  };

  // apps/live-viewer/src/analysis/detectors/communication-detector.ts
  var COMMUNICATION_WATCHDOG_SIGNAL = "communication.watchdog_tick";
  var CommunicationFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "communication");
      __publicField(this, "heartbeatLatch", new ConditionLatch());
      __publicField(this, "telemetryLatch", new ConditionLatch());
      __publicField(this, "config");
      __publicField(this, "lastHeartbeatMs");
      __publicField(this, "lastTelemetryMs");
      this.config = { ...DEFAULT_COMMUNICATION_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const isWatchdog = sample.values[COMMUNICATION_WATCHDOG_SIGNAL] === 1;
      if (!isWatchdog) {
        this.lastTelemetryMs = sample.timestampMs;
        if (sample.values["flight.base_mode"] !== void 0) this.lastHeartbeatMs = sample.timestampMs;
      }
      const findings = [];
      if (this.lastTelemetryMs !== void 0) {
        const elapsed = Math.max(0, sample.timestampMs - this.lastTelemetryMs);
        const state = this.telemetryLatch.update(
          elapsed > this.config.telemetryTimeoutMs,
          sample.timestampMs,
          this.config.activationDelayMs,
          this.config.recoveryDelayMs
        );
        if (state.cleared) findings.push({ status: "cleared", key: "telemetry" });
        if (state.breaching) findings.push(this.activeFinding(
          "telemetry",
          "TELEMETRY_TIMEOUT",
          "critical",
          elapsed,
          this.config.telemetryTimeoutMs,
          "Telemetry has stopped arriving",
          "Check the radio link and prepare for the configured failsafe response"
        ));
      }
      if (this.lastHeartbeatMs !== void 0) {
        const elapsed = Math.max(0, sample.timestampMs - this.lastHeartbeatMs);
        const state = this.heartbeatLatch.update(
          elapsed > this.config.heartbeatTimeoutMs,
          sample.timestampMs,
          this.config.activationDelayMs,
          this.config.recoveryDelayMs
        );
        if (state.cleared) findings.push({ status: "cleared", key: "heartbeat" });
        if (state.breaching) findings.push(this.activeFinding(
          "heartbeat",
          "HEARTBEAT_TIMEOUT",
          "warning",
          elapsed,
          this.config.heartbeatTimeoutMs,
          "Vehicle heartbeat has stopped arriving",
          "Verify vehicle status and the telemetry connection"
        ));
      }
      return findings;
    }
    reset() {
      this.heartbeatLatch.reset();
      this.telemetryLatch.reset();
      this.lastHeartbeatMs = void 0;
      this.lastTelemetryMs = void 0;
    }
    activeFinding(key, faultType, severity, elapsedMs, thresholdMs, message, suggestedAction) {
      return {
        status: "active",
        key,
        faultType,
        severity,
        confidence: 0.99,
        message,
        evidence: [{
          signal: `communication.${key}_age_ms`,
          value: elapsedMs,
          unit: "ms",
          threshold: thresholdMs,
          description: `${key === "heartbeat" ? "Heartbeat" : "Telemetry"} age exceeds the configured timeout`
        }],
        suggestedAction
      };
    }
  };

  // apps/live-viewer/src/analysis/detectors/vibration-detector.ts
  var VibrationFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "vibration");
      __publicField(this, "vibrationLatch", new ConditionLatch());
      __publicField(this, "clippingLatch", new ConditionLatch());
      __publicField(this, "config");
      __publicField(this, "clippingTotal");
      this.config = { ...DEFAULT_VIBRATION_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const findings = [];
      const axes = ["x", "y", "z"].map((axis) => sample.values[`vibration.${axis}_mps2`]).filter((v) => v !== void 0);
      if (axes.length > 0) {
        const peak = Math.max(...axes.map(Math.abs));
        const state = this.vibrationLatch.update(peak >= this.config.warningMps2, sample.timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
        if (state.cleared) findings.push({ status: "cleared", key: "excessive" });
        if (state.breaching) {
          const critical = peak >= this.config.criticalMps2;
          findings.push({ status: "active", key: "excessive", faultType: critical ? "VIBRATION_CRITICAL" : "VIBRATION_EXCESSIVE", severity: critical ? "critical" : "warning", confidence: 0.94, message: critical ? "Airframe vibration is critical" : "Airframe vibration is excessive", evidence: [{ signal: "vibration.peak_mps2", value: peak, unit: "m/s\xB2", threshold: critical ? this.config.criticalMps2 : this.config.warningMps2, description: "Peak vibration exceeds the configured limit" }], suggestedAction: "Land safely and inspect propellers, motors, and frame mounting" });
        }
      }
      const clipping = [0, 1, 2].map((i) => sample.values[`imu.clipping_${i}`]).filter((v) => v !== void 0);
      if (clipping.length > 0) {
        const total = clipping.reduce((sum, value) => sum + value, 0);
        const increased = this.clippingTotal !== void 0 && total > this.clippingTotal;
        this.clippingTotal = total;
        const state = this.clippingLatch.update(increased, sample.timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
        if (state.cleared) findings.push({ status: "cleared", key: "clipping" });
        if (state.breaching) findings.push({ status: "active", key: "clipping", faultType: "IMU_CLIPPING", severity: "warning", confidence: 0.97, message: "IMU clipping is increasing", evidence: [{ signal: "imu.clipping_total", value: total, unit: "count", description: "Cumulative accelerometer clipping count continues to increase" }], suggestedAction: "Reduce vibration and inspect IMU isolation before the next flight" });
      }
      return findings;
    }
    reset() {
      this.vibrationLatch.reset();
      this.clippingLatch.reset();
      this.clippingTotal = void 0;
    }
  };

  // apps/live-viewer/src/analysis/detectors/attitude-detector.ts
  var AttitudeFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "attitude");
      __publicField(this, "latch", new ConditionLatch());
      __publicField(this, "config");
      __publicField(this, "actualRoll");
      __publicField(this, "actualPitch");
      __publicField(this, "targetRoll");
      __publicField(this, "targetPitch");
      __publicField(this, "actualAtMs");
      __publicField(this, "targetAtMs");
      this.config = { ...DEFAULT_ATTITUDE_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      if (sample.values["attitude.roll_rad"] !== void 0 || sample.values["attitude.pitch_rad"] !== void 0) {
        this.actualRoll = sample.values["attitude.roll_rad"] ?? this.actualRoll;
        this.actualPitch = sample.values["attitude.pitch_rad"] ?? this.actualPitch;
        this.actualAtMs = sample.timestampMs;
      }
      if (sample.values["attitude.target_roll_rad"] !== void 0 || sample.values["attitude.target_pitch_rad"] !== void 0) {
        this.targetRoll = sample.values["attitude.target_roll_rad"] ?? this.targetRoll;
        this.targetPitch = sample.values["attitude.target_pitch_rad"] ?? this.targetPitch;
        this.targetAtMs = sample.timestampMs;
      }
      if ([this.actualRoll, this.actualPitch, this.targetRoll, this.targetPitch].some((value) => value === void 0)) return [];
      const rollError = angularError(this.actualRoll, this.targetRoll);
      const pitchError = angularError(this.actualPitch, this.targetPitch);
      const maximumError = Math.max(rollError, pitchError);
      const fresh = sample.timestampMs - (this.actualAtMs ?? 0) <= 2e3 && sample.timestampMs - (this.targetAtMs ?? 0) <= 2e3;
      const monitoring = fresh && (sample.flightPhase === "flying" || sample.flightPhase === "landing");
      const state = this.latch.update(monitoring && maximumError >= this.config.warningErrorRad, sample.timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
      if (state.cleared) return [{ status: "cleared", key: "tracking" }];
      if (!state.breaching) return [];
      const critical = maximumError >= this.config.criticalErrorRad;
      return [{ status: "active", key: "tracking", faultType: critical ? "ATTITUDE_TRACKING_CRITICAL" : "ATTITUDE_TRACKING_ERROR", severity: critical ? "critical" : "warning", confidence: 0.9, message: "Vehicle attitude is not following its target", evidence: [{ signal: rollError >= pitchError ? "attitude.roll_error_rad" : "attitude.pitch_error_rad", value: maximumError, unit: "rad", threshold: critical ? this.config.criticalErrorRad : this.config.warningErrorRad, description: "Maximum roll or pitch tracking error exceeds the configured limit" }], suggestedAction: "Reduce manoeuvring demand and land if attitude control remains degraded" }];
    }
    reset() {
      this.latch.reset();
      this.actualRoll = this.actualPitch = this.targetRoll = this.targetPitch = this.actualAtMs = this.targetAtMs = void 0;
    }
  };
  function angularError(actual, target) {
    return Math.abs(Math.atan2(Math.sin(actual - target), Math.cos(actual - target)));
  }

  // apps/live-viewer/src/analysis/detectors/altitude-loss-detector.ts
  var AltitudeLossFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "altitude-loss");
      __publicField(this, "latch", new ConditionLatch());
      __publicField(this, "config");
      __publicField(this, "throttlePct");
      __publicField(this, "descentMps");
      __publicField(this, "throttleAtMs");
      __publicField(this, "descentAtMs");
      this.config = { ...DEFAULT_ALTITUDE_LOSS_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      if (sample.values["throttle.pct"] !== void 0) {
        this.throttlePct = sample.values["throttle.pct"];
        this.throttleAtMs = sample.timestampMs;
      }
      if (sample.values["velocity.down_mps"] !== void 0) {
        this.descentMps = sample.values["velocity.down_mps"];
        this.descentAtMs = sample.timestampMs;
      }
      if (sample.values["velocity.climb_mps"] !== void 0) {
        this.descentMps = -sample.values["velocity.climb_mps"];
        this.descentAtMs = sample.timestampMs;
      }
      if (this.throttlePct === void 0 || this.descentMps === void 0) return [];
      const fresh = sample.timestampMs - (this.throttleAtMs ?? 0) <= 2e3 && sample.timestampMs - (this.descentAtMs ?? 0) <= 2e3;
      const flying = fresh && sample.flightPhase === "flying";
      const bad = flying && this.throttlePct >= this.config.minimumThrottlePct && this.descentMps >= this.config.warningDescentMps;
      const state = this.latch.update(bad, sample.timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
      if (state.cleared) return [{ status: "cleared", key: "high-throttle-descent" }];
      if (!state.breaching) return [];
      const critical = this.descentMps >= this.config.criticalDescentMps;
      return [{ status: "active", key: "high-throttle-descent", faultType: critical ? "ALTITUDE_LOSS_CRITICAL" : "ALTITUDE_LOSS_HIGH_THROTTLE", severity: critical ? "critical" : "warning", confidence: 0.93, message: critical ? "Rapid altitude loss despite high throttle" : "Vehicle is descending despite high throttle", evidence: [
        { signal: "velocity.descent_mps", value: this.descentMps, unit: "m/s", threshold: critical ? this.config.criticalDescentMps : this.config.warningDescentMps, description: "Descent rate exceeds the configured limit" },
        { signal: "throttle.pct", value: this.throttlePct, unit: "%", threshold: this.config.minimumThrottlePct, description: "Throttle remains above the high-demand threshold" }
      ], suggestedAction: "Reduce horizontal demand, verify lift response, and land immediately if safe" }];
    }
    reset() {
      this.latch.reset();
      this.throttlePct = this.descentMps = this.throttleAtMs = this.descentAtMs = void 0;
    }
  };

  // apps/live-viewer/src/analysis/detectors/ekf-detector.ts
  var EKF_GPS_GLITCH = 1 << 10;
  var EKF_ACCEL_ERROR = 1 << 11;
  var ERROR_FLAGS = EKF_GPS_GLITCH | EKF_ACCEL_ERROR;
  var EkfFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "ekf");
      __publicField(this, "latch", new ConditionLatch());
      __publicField(this, "config");
      this.config = { ...DEFAULT_EKF_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const flags = sample.values["ekf.flags"];
      const variances = Object.entries(sample.values).filter(([key]) => key.startsWith("ekf.") && key.endsWith("_variance"));
      if (flags === void 0 && variances.length === 0) return [];
      const maximum = variances.reduce((max2, [, value]) => Math.max(max2, value), 0);
      const errorFlags = flags === void 0 ? 0 : Math.trunc(flags) & ERROR_FLAGS;
      const bad = errorFlags !== 0 || maximum >= this.config.warningVariance;
      const state = this.latch.update(bad, sample.timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
      if (state.cleared) return [{ status: "cleared", key: "health" }];
      if (!state.breaching) return [];
      const critical = errorFlags !== 0 || maximum >= this.config.criticalVariance;
      const evidence = errorFlags !== 0 ? { signal: "ekf.error_flags", value: errorFlags, unit: "bitmask", threshold: 0, description: "EKF reports GPS glitch or accelerometer error flags" } : { signal: "ekf.maximum_variance", value: maximum, unit: "variance", threshold: critical ? this.config.criticalVariance : this.config.warningVariance, description: "Maximum EKF variance exceeds the configured limit" };
      return [{ status: "active", key: "health", faultType: critical ? "EKF_HEALTH_CRITICAL" : "EKF_VARIANCE_HIGH", severity: critical ? "critical" : "warning", confidence: 0.95, message: critical ? "Navigation estimator health is critical" : "Navigation estimator variance is high", evidence: [evidence], suggestedAction: "Avoid GPS-dependent modes and land safely if navigation remains unreliable" }];
    }
    reset() {
      this.latch.reset();
    }
  };

  // apps/live-viewer/src/analysis/detectors/sensor-staleness-detector.ts
  var LOG_PAUSE_MS = 1e3;
  var SensorStalenessFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "sensor-staleness");
      __publicField(this, "missingLatch", new ConditionLatch());
      __publicField(this, "frozenLatch", new ConditionLatch());
      __publicField(this, "config");
      __publicField(this, "lastSampleMs");
      __publicField(this, "lastReceivedMs");
      __publicField(this, "lastChangedMs");
      __publicField(this, "lastRoll");
      __publicField(this, "lastPitch");
      this.config = { ...DEFAULT_SENSOR_STALENESS_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const gapMs = sample.timestampMs - (this.lastSampleMs ?? sample.timestampMs);
      this.lastSampleMs = sample.timestampMs;
      if (sample.source === "dataflash" && gapMs > LOG_PAUSE_MS) {
        if (this.lastReceivedMs !== void 0) this.lastReceivedMs += gapMs;
        if (this.lastChangedMs !== void 0) this.lastChangedMs += gapMs;
      }
      const roll = sample.values["attitude.roll_rad"];
      const pitch = sample.values["attitude.pitch_rad"];
      if (roll !== void 0 || pitch !== void 0) {
        const changed = this.lastRoll === void 0 || this.lastPitch === void 0 || Math.abs((roll ?? this.lastRoll) - this.lastRoll) > this.config.changeEpsilonRad || Math.abs((pitch ?? this.lastPitch) - this.lastPitch) > this.config.changeEpsilonRad;
        this.lastReceivedMs = sample.timestampMs;
        if (changed) this.lastChangedMs = sample.timestampMs;
        this.lastRoll = roll ?? this.lastRoll;
        this.lastPitch = pitch ?? this.lastPitch;
      }
      if (this.lastReceivedMs === void 0 || this.lastChangedMs === void 0) return [];
      const monitoring = sample.flightPhase === "flying" || sample.flightPhase === "landing";
      const receiveAge = Math.max(0, sample.timestampMs - this.lastReceivedMs);
      const changeAge = Math.max(0, sample.timestampMs - this.lastChangedMs);
      const missing = monitoring && receiveAge > this.config.missingTimeoutMs;
      const frozen = monitoring && !missing && changeAge > this.config.frozenTimeoutMs;
      const findings = [];
      this.apply(findings, this.missingLatch, "attitude-missing", missing, sample.timestampMs, {
        faultType: "ATTITUDE_SENSOR_MISSING",
        severity: "critical",
        confidence: 0.98,
        message: "Attitude telemetry has stopped updating",
        signal: "sensor.attitude_age_ms",
        value: receiveAge,
        threshold: this.config.missingTimeoutMs,
        description: "Time since the last attitude sample exceeds the configured timeout",
        action: "Use a safe fallback mode and land immediately if attitude data remains unavailable"
      });
      this.apply(findings, this.frozenLatch, "attitude-frozen", frozen, sample.timestampMs, {
        faultType: "ATTITUDE_SENSOR_FROZEN",
        severity: "warning",
        confidence: 0.86,
        message: "Attitude sensor values appear frozen",
        signal: "sensor.attitude_unchanged_ms",
        value: changeAge,
        threshold: this.config.frozenTimeoutMs,
        description: "Attitude values have remained unchanged beyond the configured limit",
        action: "Avoid aggressive manoeuvres and land to inspect the attitude sensors"
      });
      return findings;
    }
    reset() {
      this.missingLatch.reset();
      this.frozenLatch.reset();
      this.lastSampleMs = this.lastReceivedMs = this.lastChangedMs = this.lastRoll = this.lastPitch = void 0;
    }
    apply(findings, latch, key, bad, timestampMs, detail) {
      const state = latch.update(bad, timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
      if (state.cleared) findings.push({ status: "cleared", key });
      if (state.breaching) findings.push({ status: "active", key, faultType: detail.faultType, severity: detail.severity, confidence: detail.confidence, message: detail.message, evidence: [{ signal: detail.signal, value: detail.value, unit: "ms", threshold: detail.threshold, description: detail.description }], suggestedAction: detail.action });
    }
  };

  // apps/live-viewer/src/analysis/detectors/motor-imbalance-detector.ts
  var MotorImbalanceFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "motor-imbalance");
      __publicField(this, "latch", new ConditionLatch());
      __publicField(this, "config");
      this.config = { ...DEFAULT_MOTOR_IMBALANCE_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const rpms = Object.entries(sample.values).filter(([key]) => /^esc\.\d+\.rpm$/.test(key)).map(([, value]) => Math.abs(value));
      if (rpms.length < 2) return [];
      const mean2 = rpms.reduce((sum, value) => sum + value, 0) / rpms.length;
      const deviation = mean2 > 0 ? Math.max(...rpms.map((value) => Math.abs(value - mean2))) / mean2 : 0;
      const bad = mean2 >= this.config.minimumMeanRpm && deviation >= this.config.warningDeviationRatio;
      const state = this.latch.update(bad, sample.timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
      if (state.cleared) return [{ status: "cleared", key: "rpm" }];
      if (!state.breaching) return [];
      const critical = deviation >= this.config.criticalDeviationRatio;
      return [{ status: "active", key: "rpm", faultType: critical ? "MOTOR_IMBALANCE_CRITICAL" : "MOTOR_ESC_IMBALANCE", severity: critical ? "critical" : "warning", confidence: 0.88, message: critical ? "Motor RPM imbalance is critical" : "Motor or ESC RPM imbalance detected", evidence: [
        { signal: "motor.maximum_rpm_deviation_ratio", value: deviation, unit: "ratio", threshold: critical ? this.config.criticalDeviationRatio : this.config.warningDeviationRatio, description: "Maximum motor RPM deviation from the group mean exceeds the limit" },
        { signal: "motor.mean_rpm", value: mean2, unit: "rpm", threshold: this.config.minimumMeanRpm, description: "Mean RPM is high enough for imbalance monitoring" }
      ], suggestedAction: "Land safely and inspect motors, propellers, ESCs, and wiring" }];
    }
    reset() {
      this.latch.reset();
    }
  };

  // apps/live-viewer/src/analysis/detectors/temperature-detector.ts
  var TemperatureFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "temperature");
      __publicField(this, "latches", { imu: new ConditionLatch(), battery: new ConditionLatch(), esc: new ConditionLatch() });
      __publicField(this, "config");
      this.config = { ...DEFAULT_TEMPERATURE_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const findings = [];
      this.check(findings, sample, "imu", sample.values["imu.temperature_c"], "imu.temperature_c");
      this.check(findings, sample, "battery", sample.values["battery.temperature_c"], "battery.temperature_c");
      const escEntries = Object.entries(sample.values).filter(([key]) => /^esc\.\d+\.temperature_c$/.test(key));
      if (escEntries.length > 0) {
        const hottest = escEntries.reduce((max2, entry) => entry[1] > max2[1] ? entry : max2);
        this.check(findings, sample, "esc", hottest[1], hottest[0]);
      }
      return findings;
    }
    reset() {
      Object.values(this.latches).forEach((latch) => latch.reset());
    }
    check(findings, sample, kind, value, signal) {
      if (value === void 0) return;
      const warning = this.config[`${kind}WarningC`];
      const criticalLimit = this.config[`${kind}CriticalC`];
      const state = this.latches[kind].update(value >= warning, sample.timestampMs, this.config.activationDelayMs, this.config.recoveryDelayMs);
      if (state.cleared) findings.push({ status: "cleared", key: kind });
      if (!state.breaching) return;
      const critical = value >= criticalLimit;
      findings.push({ status: "active", key: kind, faultType: `${kind.toUpperCase()}_TEMPERATURE_${critical ? "CRITICAL" : "HIGH"}`, severity: critical ? "critical" : "warning", confidence: 0.96, message: `${kind === "esc" ? "ESC" : kind[0].toUpperCase() + kind.slice(1)} temperature is ${critical ? "critical" : "high"}`, evidence: [{ signal, value, unit: "\xB0C", threshold: critical ? criticalLimit : warning, description: "Measured temperature exceeds the configured limit" }], suggestedAction: "Reduce load and land safely to inspect cooling and hardware condition" });
    }
  };

  // apps/live-viewer/src/analysis/detectors/status-text-detector.ts
  var IMPORTANT_PATTERN = /failsafe|failure|failed|critical|emergency|crash|ekf|vibration|temperature high|overheat|motor error|esc error|battery (low|critical|failed)|gps (lost|glitch|failed)/i;
  var ROUTINE_PATTERN = /(yaw|tilt) alignment complete|yaw aligned|ekf\d? active|is using gps|origin set|(?<!not )initiali[sz]ed|failsafe:? (off|cleared)|: resolved$|^logging @sys/i;
  var StatusTextFaultDetector = class {
    constructor(config = {}) {
      __publicField(this, "id", "vehicle-status");
      __publicField(this, "systemLatch", new ConditionLatch());
      __publicField(this, "config");
      __publicField(this, "textAlert");
      __publicField(this, "textActive", false);
      this.config = { ...DEFAULT_STATUS_TEXT_DETECTOR_CONFIG, ...config };
    }
    evaluate(sample) {
      const findings = [];
      const systemStatus = sample.values["flight.system_status"];
      if (systemStatus !== void 0) {
        const abnormal = systemStatus >= 5;
        const state = this.systemLatch.update(abnormal, sample.timestampMs, 0, 2e3);
        if (state.cleared) findings.push({ status: "cleared", key: "system-failsafe" });
        if (state.breaching) {
          const critical = systemStatus >= 6;
          findings.push({ status: "active", key: "system-failsafe", faultType: critical ? "VEHICLE_EMERGENCY_STATE" : "VEHICLE_CRITICAL_STATE", severity: critical ? "critical" : "warning", confidence: 0.99, message: critical ? "Vehicle reports an emergency or termination state" : "Vehicle reports a critical system state", evidence: [{ signal: "flight.system_status", value: systemStatus, unit: "enum", threshold: 5, description: "MAVLink system status is critical or worse" }], suggestedAction: "Follow the vehicle failsafe procedure and land as soon as safely possible" });
        }
      }
      const text = sample.textValues?.["status.text"];
      const severityCode = sample.values["status.severity"];
      if (text && severityCode !== void 0 && (severityCode <= 3 || IMPORTANT_PATTERN.test(text) && !ROUTINE_PATTERN.test(text))) {
        const current = this.textAlert;
        const milder = current && severityCode > current.severityCode && sample.timestampMs - current.seenAtMs <= this.config.activeDurationMs;
        if (!milder) this.textAlert = { text, severityCode, seenAtMs: sample.timestampMs };
      }
      if (this.textAlert) {
        const expired = sample.timestampMs - this.textAlert.seenAtMs > this.config.activeDurationMs;
        if (expired) {
          if (this.textActive) findings.push({ status: "cleared", key: "important-text" });
          this.textActive = false;
          this.textAlert = void 0;
        } else {
          this.textActive = true;
          const severity = mapMavSeverity(this.textAlert.severityCode);
          findings.push({ status: "active", key: "important-text", faultType: "IMPORTANT_STATUS_TEXT", severity, confidence: this.textAlert.severityCode <= 3 ? 0.98 : 0.85, message: this.textAlert.text, evidence: [{ signal: "status.severity", value: this.textAlert.severityCode, unit: "enum", threshold: 3, description: "Vehicle status message is important by severity or safety keyword" }], suggestedAction: "Review the vehicle message and follow the applicable failsafe or maintenance procedure" });
        }
      }
      return findings;
    }
    reset() {
      this.systemLatch.reset();
      this.textAlert = void 0;
      this.textActive = false;
    }
  };
  function mapMavSeverity(code) {
    if (code <= 2) return "critical";
    if (code <= 4) return "warning";
    return "caution";
  }

  // apps/live-viewer/src/analysis/ml/window-features.ts
  var GRID_MS = 200;
  var WINDOW_MS = 5e3;
  var STRIDE_MS = 2500;
  var STALE_MS = 1e3;
  var GRID_POINTS = WINDOW_MS / GRID_MS;
  var MIN_COVERAGE = 0.4;
  var FEATURE_NAMES = [
    "battery_voltage_slope_pct_s",
    "battery_sag_ratio",
    "battery_current_slope_pct_s",
    "accel_mag_mean",
    "accel_mag_std",
    "gyro_mag_mean",
    "gyro_mag_std",
    "gyro_mag_max",
    "roll_abs_max",
    "pitch_abs_max",
    "roll_std",
    "pitch_std",
    "roll_error_abs_mean",
    "pitch_error_abs_mean",
    "attitude_error_abs_max",
    "climb_rate_mean",
    "climb_rate_std",
    "airspeed_mean",
    "airspeed_slope",
    "ground_speed_mean",
    "throttle_mean",
    "vibration_max",
    "ekf_ratio_max",
    "gps_satellites_min",
    "gps_hdop_max",
    "actuator_spread_mean",
    "actuator_max_mean",
    "actuator_saturation_frac",
    "actuator_std_max",
    "rate_error_abs_mean",
    "rate_error_abs_max",
    "ekf_velocity_ratio_max",
    "ekf_position_ratio_max",
    "ekf_height_ratio_max",
    "ekf_compass_ratio_max",
    "position_jump_max",
    "height_jump_max",
    "position_velocity_gap",
    "height_velocity_gap",
    "position_error_mean",
    "height_error_mean",
    "height_std"
  ];
  var EKF_RATIO_SIGNALS = [
    "ekf.velocity_variance",
    "ekf.position_variance",
    "ekf.height_variance",
    "ekf.compass_variance",
    "ekf.pos_horiz_variance",
    "ekf.pos_vert_variance",
    "ekf.velocity_test_ratio",
    "ekf.position_test_ratio",
    "ekf.height_test_ratio",
    "ekf.magnetometer_test_ratio"
  ];
  var EKF_AXIS_SIGNALS = {
    ekfVelocity: ["ekf.velocity_test_ratio", "ekf.velocity_variance"],
    ekfPosition: ["ekf.position_test_ratio", "ekf.position_variance", "ekf.pos_horiz_variance"],
    ekfHeight: ["ekf.height_test_ratio", "ekf.height_variance", "ekf.pos_vert_variance"],
    ekfCompass: ["ekf.magnetometer_test_ratio", "ekf.compass_variance"]
  };
  var ACTUATOR_SIGNALS = Array.from({ length: 16 }, (_, index) => `actuator.output_${index + 1}_us`);
  var PWM_MIN = 800;
  var PWM_MAX = 2200;
  var SATURATION_LOW = 1050;
  var SATURATION_HIGH = 1950;
  var WindowFeatureExtractor = class {
    /** `onGridPoint` receives every 5 Hz snapshot, for models that read raw sequences. */
    constructor(onGridPoint) {
      __publicField(this, "onGridPoint", onGridPoint);
      __publicField(this, "latest", /* @__PURE__ */ new Map());
      __publicField(this, "grid", []);
      __publicField(this, "nextGridMs");
      __publicField(this, "nextWindowEndMs");
      __publicField(this, "phase", "unknown");
      __publicField(this, "family", "unknown");
    }
    /** Feeds one sample; returns every window that the sample completed. */
    push(sample) {
      if (!Number.isFinite(sample.timestampMs)) return [];
      const windows = [];
      if (this.nextGridMs !== void 0 && sample.timestampMs - this.nextGridMs > WINDOW_MS) {
        this.grid.length = 0;
        this.latest.clear();
        this.nextGridMs = void 0;
        this.nextWindowEndMs = void 0;
      }
      this.nextGridMs ?? (this.nextGridMs = sample.timestampMs);
      this.nextWindowEndMs ?? (this.nextWindowEndMs = sample.timestampMs + WINDOW_MS);
      while (this.nextGridMs < sample.timestampMs) {
        const point = this.snapshot(this.nextGridMs);
        this.grid.push(point);
        this.onGridPoint?.(this.nextGridMs, point, this.phase);
        if (this.grid.length > GRID_POINTS) this.grid.shift();
        this.nextGridMs += GRID_MS;
        if (this.nextGridMs >= this.nextWindowEndMs && this.grid.length === GRID_POINTS) {
          windows.push({ endMs: this.nextWindowEndMs, phase: this.phase, family: this.family, features: computeFeatures(this.grid) });
          this.nextWindowEndMs += STRIDE_MS;
        }
      }
      for (const [signal, value] of Object.entries(sample.values)) {
        if (Number.isFinite(value)) this.latest.set(signal, { value, timestampMs: sample.timestampMs });
      }
      if (sample.flightPhase) this.phase = sample.flightPhase;
      if (sample.vehicle?.family) this.family = sample.vehicle.family;
      return windows;
    }
    reset() {
      this.latest.clear();
      this.grid.length = 0;
      this.nextGridMs = void 0;
      this.nextWindowEndMs = void 0;
      this.phase = "unknown";
      this.family = "unknown";
    }
    value(signal, atMs) {
      const entry = this.latest.get(signal);
      return entry && atMs - entry.timestampMs <= STALE_MS ? entry.value : void 0;
    }
    snapshot(atMs) {
      const get = (signal) => this.value(signal, atMs);
      const roll = get("attitude.roll_rad");
      const pitch = get("attitude.pitch_rad");
      const targetRoll = get("attitude.target_roll_rad");
      const targetPitch = get("attitude.target_pitch_rad");
      const down = get("velocity.down_mps");
      const north = get("velocity.north_mps");
      const east = get("velocity.east_mps");
      const ekf = EKF_RATIO_SIGNALS.map(get).filter(isNumber);
      const vibration = ["x", "y", "z"].map((axis) => get(`vibration.${axis}_mps2`)).filter(isNumber);
      const first = (signals) => signals.map(get).find(isNumber);
      const localNorth = get("position.north_m");
      const localEast = get("position.east_m");
      const localDown = get("position.down_m");
      const rateErrors = [["x", "roll"], ["y", "pitch"], ["z", "yaw"]].map(([axis, name]) => difference(get(`imu.${axis}gyro_radps`) ?? get(`attitude.${name}speed_rad_per_s`), get(`attitude.target_${name}speed_rad_per_s`)));
      const actuators = ACTUATOR_SIGNALS.map(get).map((pulse) => isNumber(pulse) && pulse >= PWM_MIN && pulse <= PWM_MAX ? pulse : void 0);
      return {
        voltage: get("battery.voltage_v"),
        current: get("battery.current_a"),
        accel: magnitude(get("imu.xacc_mps2"), get("imu.yacc_mps2"), get("imu.zacc_mps2")),
        gyro: magnitude(get("imu.xgyro_radps"), get("imu.ygyro_radps"), get("imu.zgyro_radps")) ?? magnitude(get("attitude.rollspeed_rad_per_s"), get("attitude.pitchspeed_rad_per_s"), get("attitude.yawspeed_rad_per_s")),
        roll,
        pitch,
        rollError: roll !== void 0 && targetRoll !== void 0 ? wrapAngle(roll - targetRoll) : void 0,
        pitchError: pitch !== void 0 && targetPitch !== void 0 ? wrapAngle(pitch - targetPitch) : void 0,
        climb: get("velocity.climb_mps") ?? (down !== void 0 ? -down : void 0),
        airspeed: get("speed.air_mps"),
        groundSpeed: get("speed.ground_mps") ?? get("gps.ground_speed_mps") ?? magnitude(north, east),
        throttle: get("throttle.pct"),
        vibration: vibration.length ? Math.max(...vibration) : void 0,
        ekf: ekf.length ? Math.max(...ekf) : void 0,
        ekfVelocity: first(EKF_AXIS_SIGNALS.ekfVelocity),
        ekfPosition: first(EKF_AXIS_SIGNALS.ekfPosition),
        ekfHeight: first(EKF_AXIS_SIGNALS.ekfHeight),
        ekfCompass: first(EKF_AXIS_SIGNALS.ekfCompass),
        rateError: magnitude(...rateErrors),
        north: localNorth,
        east: localEast,
        down: localDown,
        velocityNorth: north,
        velocityEast: east,
        velocityDown: down,
        positionError: magnitude(difference(localNorth, get("position.target_north_m")), difference(localEast, get("position.target_east_m"))),
        heightError: magnitude(difference(localDown, get("position.target_down_m"))),
        satellites: get("gps.satellites"),
        hdop: get("gps.hdop"),
        actuators: actuators.some(isNumber) ? actuators : void 0
      };
    }
  };
  function computeFeatures(grid) {
    const series = (key) => grid.map((point) => point?.[key]);
    const voltage = series("voltage");
    const current = series("current");
    const accel = series("accel");
    const gyro = series("gyro");
    const roll = series("roll");
    const pitch = series("pitch");
    const rollError = series("rollError");
    const pitchError = series("pitchError");
    const climb = series("climb");
    const airspeed = series("airspeed");
    const actuators = grid.map((point) => point?.actuators);
    const active = actuators.map((outputs) => outputs?.filter(isNumber));
    const spreads = active.map((outputs) => outputs ? Math.max(...outputs) - Math.min(...outputs) : void 0);
    const maxima = active.map((outputs) => outputs ? Math.max(...outputs) : void 0);
    const saturation = active.map((outputs) => outputs ? outputs.filter((pulse) => pulse <= SATURATION_LOW || pulse >= SATURATION_HIGH).length / outputs.length : void 0);
    const absolute = (values) => values.map((value) => value === void 0 ? void 0 : Math.abs(value));
    const voltageMean = stat(voltage, mean);
    const currentMean = stat(current, mean);
    const rollErrorMax = stat(absolute(rollError), max);
    const pitchErrorMax = stat(absolute(pitchError), max);
    const horizontal = unexplainedSteps(grid, [["north", "velocityNorth"], ["east", "velocityEast"]]);
    const vertical = unexplainedSteps(grid, [["down", "velocityDown"]]);
    const features = {
      battery_voltage_slope_pct_s: ratio(stat(voltage, slope), voltageMean, 100),
      battery_sag_ratio: voltageMean !== null && voltageMean > 0 ? (voltageMean - stat(voltage, min)) / voltageMean : null,
      // Offset keeps the ratio finite when an aircraft idles near zero amps.
      battery_current_slope_pct_s: ratio(stat(current, slope), currentMean === null ? null : Math.abs(currentMean) + 1, 100),
      accel_mag_mean: stat(accel, mean),
      accel_mag_std: stat(accel, std),
      gyro_mag_mean: stat(gyro, mean),
      gyro_mag_std: stat(gyro, std),
      gyro_mag_max: stat(gyro, max),
      roll_abs_max: stat(absolute(roll), max),
      pitch_abs_max: stat(absolute(pitch), max),
      roll_std: stat(roll, std),
      pitch_std: stat(pitch, std),
      roll_error_abs_mean: stat(absolute(rollError), mean),
      pitch_error_abs_mean: stat(absolute(pitchError), mean),
      attitude_error_abs_max: rollErrorMax === null && pitchErrorMax === null ? null : Math.max(rollErrorMax ?? 0, pitchErrorMax ?? 0),
      climb_rate_mean: stat(climb, mean),
      climb_rate_std: stat(climb, std),
      airspeed_mean: stat(airspeed, mean),
      airspeed_slope: stat(airspeed, slope),
      ground_speed_mean: stat(series("groundSpeed"), mean),
      throttle_mean: stat(series("throttle"), mean),
      vibration_max: stat(series("vibration"), max),
      ekf_ratio_max: stat(series("ekf"), max),
      gps_satellites_min: stat(series("satellites"), min),
      gps_hdop_max: stat(series("hdop"), max),
      actuator_spread_mean: stat(spreads, mean),
      actuator_max_mean: stat(maxima, mean),
      actuator_saturation_frac: stat(saturation, mean),
      actuator_std_max: channelStdMax(actuators),
      rate_error_abs_mean: stat(series("rateError"), mean),
      rate_error_abs_max: stat(series("rateError"), max),
      ekf_velocity_ratio_max: stat(series("ekfVelocity"), max),
      ekf_position_ratio_max: stat(series("ekfPosition"), max),
      ekf_height_ratio_max: stat(series("ekfHeight"), max),
      ekf_compass_ratio_max: stat(series("ekfCompass"), max),
      position_jump_max: stat(horizontal.map(length), max),
      height_jump_max: stat(vertical.map(length), max),
      position_velocity_gap: stat(horizontal, netLength),
      height_velocity_gap: stat(vertical, netLength),
      position_error_mean: stat(series("positionError"), mean),
      height_error_mean: stat(series("heightError"), mean),
      height_std: stat(series("down"), std)
    };
    return FEATURE_NAMES.map((name) => features[name]);
  }
  function unexplainedSteps(grid, axes) {
    return grid.map((point, index) => {
      const before = index > 0 ? grid[index - 1] : void 0;
      const steps = axes.map(([position, velocity]) => {
        const moved = difference(point?.[position], before?.[position]);
        const speeds = [point?.[velocity], before?.[velocity]];
        return moved === void 0 || !speeds.every(isNumber) ? void 0 : moved - (speeds[0] + speeds[1]) / 2 * GRID_MS / 1e3;
      });
      return steps.every(isNumber) ? steps : void 0;
    });
  }
  var length = (step) => step && Math.hypot(...step);
  var netLength = (steps) => Math.hypot(...steps[0].map((_, axis) => steps.reduce((sum, step) => sum + step[axis], 0)));
  function stat(values, reducer) {
    const present = [];
    const indices = [];
    values.forEach((value, index) => {
      if (value !== void 0) {
        present.push(value);
        indices.push(index);
      }
    });
    if (present.length < Math.max(2, values.length * MIN_COVERAGE)) return null;
    const result = reducer(present, indices);
    return Number.isFinite(result) ? result : null;
  }
  var mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  var min = (values) => Math.min(...values);
  var max = (values) => Math.max(...values);
  var std = (values) => {
    const average = mean(values, []);
    return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length);
  };
  var slope = (values, indices) => {
    const seconds = indices.map((index) => index * GRID_MS / 1e3);
    const meanT = mean(seconds, []);
    const meanV = mean(values, []);
    let covariance = 0;
    let variance = 0;
    seconds.forEach((t, index) => {
      covariance += (t - meanT) * (values[index] - meanV);
      variance += (t - meanT) ** 2;
    });
    return variance > 0 ? covariance / variance : 0;
  };
  function channelStdMax(actuators) {
    const width = Math.max(0, ...actuators.map((outputs) => outputs?.length ?? 0));
    let best = null;
    for (let channel = 0; channel < width; channel += 1) {
      const value = stat(actuators.map((outputs) => outputs?.[channel]), std);
      if (value !== null) best = Math.max(best ?? 0, value);
    }
    return best;
  }
  function ratio(numerator, denominator, scale) {
    return numerator === null || denominator === null || denominator === 0 ? null : numerator / denominator * scale;
  }
  function magnitude(...parts) {
    return parts.every(isNumber) ? Math.hypot(...parts) : void 0;
  }
  function difference(a, b) {
    return a === void 0 || b === void 0 ? void 0 : a - b;
  }
  function wrapAngle(radians) {
    return Math.atan2(Math.sin(radians), Math.cos(radians));
  }
  function isNumber(value) {
    return value !== void 0 && Number.isFinite(value);
  }

  // apps/live-viewer/src/analysis/ml/portable-ensemble.ts
  function validatePortableFaultModel(value) {
    if (!value || typeof value !== "object") return null;
    const model = value;
    if (model.schema_version !== "2.0.0" || model.model_kind !== "aerovane-fault-model" || model.advisory_only !== true) return null;
    if (!model.features?.length || model.features.some((name, index) => name !== FEATURE_NAMES[index])) return null;
    if (!Number.isInteger(model.persistence_windows) || model.persistence_windows < 1) return null;
    if (model.explanation?.median?.length !== model.features.length || model.explanation?.scale?.length !== model.features.length) return null;
    const normal = model.normal_model;
    if (normal?.kind !== "isolation-forest" || !normal.trees?.length || normal.imputation?.length !== normal.feature_indices?.length) return null;
    if (!normal.trees.every(validTree) || !Number.isFinite(normal.threshold) || !(normal.normaliser > 0)) return null;
    if (model.classifier) {
      const classifier = model.classifier;
      if (classifier.kind !== "gradient-boosted-trees" || !classifier.classes.includes("normal")) return null;
      if (classifier.trees.length !== classifier.baseline.length || !classifier.trees.every((trees) => trees.every(validTree))) return null;
      if (!model.calibration || model.calibration.x.length !== model.calibration.y.length || model.calibration.x.length === 0) return null;
      if (!Number.isFinite(model.decision_threshold)) return null;
    }
    return model;
  }
  function validTree(tree) {
    const count = tree.feature?.length;
    if (!count || ![tree.threshold, tree.left, tree.right, tree.value].every((array) => array?.length === count)) return false;
    for (let node = 0; node < count; node += 1) {
      if (tree.feature[node] === -1) continue;
      if (!(tree.feature[node] >= 0 && tree.feature[node] < FEATURE_NAMES.length)) return false;
      if (!(tree.left[node] > node && tree.left[node] < count && tree.right[node] > node && tree.right[node] < count)) return false;
    }
    return true;
  }
  function walk(tree, x) {
    let node = 0;
    while (tree.feature[node] !== -1) {
      const value = x[tree.feature[node]];
      const goLeft = value === null || value === void 0 || !Number.isFinite(value) ? tree.missing_left?.[node] ?? true : value <= tree.threshold[node];
      node = goLeft ? tree.left[node] : tree.right[node];
    }
    return tree.value[node];
  }
  function isolationScore(model, features) {
    const x = new Array(FEATURE_NAMES.length).fill(null);
    model.feature_indices.forEach((index, position) => {
      const value = features[index];
      x[index] = value === null || !Number.isFinite(value) ? model.imputation[position] : value;
    });
    const total = model.trees.reduce((sum, tree) => sum + walk(tree, x), 0);
    return 2 ** (-(total / model.trees.length) / model.normaliser);
  }
  function boostedProbabilities(model, features) {
    const used = new Set(model.feature_indices);
    const x = features.map((value, index) => used.has(index) ? value : null);
    const raw = model.baseline.map((base, output) => model.trees[output].reduce((sum, tree) => sum + walk(tree, x), base));
    if (model.link === "sigmoid") {
      const p = 1 / (1 + Math.exp(-raw[0]));
      return [1 - p, p];
    }
    const peak = Math.max(...raw);
    const exp = raw.map((value) => Math.exp(value - peak));
    const total = exp.reduce((sum, value) => sum + value, 0);
    return exp.map((value) => value / total);
  }
  function applyIsotonic(calibration, score) {
    const { x, y } = calibration;
    if (score <= x[0]) return y[0];
    if (score >= x[x.length - 1]) return y[y.length - 1];
    let high = 1;
    while (x[high] < score) high += 1;
    const low = high - 1;
    if (x[high] === x[low]) return y[high];
    return y[low] + (y[high] - y[low]) * (score - x[low]) / (x[high] - x[low]);
  }

  // apps/live-viewer/src/analysis/ml/fault-model-detector.ts
  var FAULT_TYPES = {
    engine_failure: "ML_ENGINE_FAILURE",
    control_surface_failure: "ML_CONTROL_SURFACE_FAILURE",
    navigation_state_estimation: "ML_NAVIGATION_ANOMALY",
    vibration_mechanical: "ML_MECHANICAL_ANOMALY"
  };
  var FAULT_NAMES = {
    engine_failure: "engine or motor failure",
    control_surface_failure: "control-surface failure",
    navigation_state_estimation: "navigation or estimator fault",
    vibration_mechanical: "mechanical fault"
  };
  var FEATURE_LABELS = {
    battery_voltage_slope_pct_s: { label: "Battery voltage trend", unit: "%/s" },
    battery_sag_ratio: { label: "Battery voltage sag", unit: "ratio" },
    battery_current_slope_pct_s: { label: "Battery current trend", unit: "%/s" },
    accel_mag_mean: { label: "Acceleration", unit: "m/s\xB2" },
    accel_mag_std: { label: "Acceleration variation", unit: "m/s\xB2" },
    gyro_mag_mean: { label: "Rotation rate", unit: "rad/s" },
    gyro_mag_std: { label: "Rotation-rate variation", unit: "rad/s" },
    gyro_mag_max: { label: "Peak rotation rate", unit: "rad/s" },
    roll_abs_max: { label: "Peak roll", unit: "rad" },
    pitch_abs_max: { label: "Peak pitch", unit: "rad" },
    roll_std: { label: "Roll variation", unit: "rad" },
    pitch_std: { label: "Pitch variation", unit: "rad" },
    roll_error_abs_mean: { label: "Roll error", unit: "rad" },
    pitch_error_abs_mean: { label: "Pitch error", unit: "rad" },
    attitude_error_abs_max: { label: "Peak attitude error", unit: "rad" },
    climb_rate_mean: { label: "Climb rate", unit: "m/s" },
    climb_rate_std: { label: "Climb-rate variation", unit: "m/s" },
    airspeed_mean: { label: "Airspeed", unit: "m/s" },
    airspeed_slope: { label: "Airspeed trend", unit: "m/s\xB2" },
    ground_speed_mean: { label: "Ground speed", unit: "m/s" },
    throttle_mean: { label: "Throttle", unit: "%" },
    vibration_max: { label: "Peak vibration", unit: "m/s\xB2" },
    ekf_ratio_max: { label: "EKF innovation ratio", unit: "ratio" },
    gps_satellites_min: { label: "Satellites", unit: "count" },
    gps_hdop_max: { label: "GPS HDOP", unit: "ratio" },
    actuator_spread_mean: { label: "Output spread", unit: "us" },
    actuator_max_mean: { label: "Highest output", unit: "us" },
    actuator_saturation_frac: { label: "Outputs at their limit", unit: "ratio" },
    actuator_std_max: { label: "Output activity", unit: "us" },
    rate_error_abs_mean: { label: "Rotation-rate error", unit: "rad/s" },
    rate_error_abs_max: { label: "Peak rotation-rate error", unit: "rad/s" },
    ekf_velocity_ratio_max: { label: "EKF velocity check", unit: "ratio" },
    ekf_position_ratio_max: { label: "EKF position check", unit: "ratio" },
    ekf_height_ratio_max: { label: "EKF height check", unit: "ratio" },
    ekf_compass_ratio_max: { label: "EKF compass check", unit: "ratio" },
    position_jump_max: { label: "Position jump", unit: "m" },
    height_jump_max: { label: "Height jump", unit: "m" },
    position_velocity_gap: { label: "Position drift", unit: "m" },
    height_velocity_gap: { label: "Height drift", unit: "m" },
    position_error_mean: { label: "Distance from target position", unit: "m" },
    height_error_mean: { label: "Distance from target height", unit: "m" },
    height_std: { label: "Height variation", unit: "m" }
  };
  var FaultModelDetector = class {
    constructor(artifacts) {
      __publicField(this, "id", "ml-fault-model");
      __publicField(this, "models", /* @__PURE__ */ new Map());
      __publicField(this, "extractor", new WindowFeatureExtractor());
      __publicField(this, "run", 0);
      __publicField(this, "lastWindowEndMs");
      __publicField(this, "activeKey");
      for (const artifact of artifacts) {
        const model = validatePortableFaultModel(artifact);
        if (model?.release?.approved) this.models.set(model.family, model);
      }
    }
    get families() {
      return [...this.models.keys()];
    }
    evaluate(sample) {
      if (this.models.size === 0) return [];
      const findings = [];
      for (const window2 of this.extractor.push(sample)) {
        const model = this.models.get(window2.family);
        const score = model && window2.phase === "flying" ? this.score(model, window2.features) : void 0;
        const approved = score !== void 0 && model.release.approved_faults.includes(score.fault);
        const above = approved && score.probability >= this.threshold(model, score);
        const consecutive = this.lastWindowEndMs !== void 0 && window2.endMs - this.lastWindowEndMs === STRIDE_MS;
        this.lastWindowEndMs = window2.endMs;
        this.run = above ? consecutive ? this.run + 1 : 1 : 0;
        if (above && this.run >= model.persistence_windows) {
          const key = `ml-${score.fault}`;
          if (this.activeKey && this.activeKey !== key) findings.push({ status: "cleared", key: this.activeKey });
          this.activeKey = key;
          findings.push(this.finding(model, window2, score));
        } else if (!above && this.activeKey) {
          findings.push({ status: "cleared", key: this.activeKey });
          this.activeKey = void 0;
        }
      }
      return findings;
    }
    reset() {
      this.extractor.reset();
      this.run = 0;
      this.lastWindowEndMs = void 0;
      this.activeKey = void 0;
    }
    threshold(model, score) {
      return score.source === "classifier" ? model.decision_threshold : model.normal_model.threshold;
    }
    score(model, features) {
      if (!model.classifier || !model.calibration) {
        return { probability: isolationScore(model.normal_model, features), fault: "unusual_behaviour", source: "normal_model" };
      }
      const probabilities = boostedProbabilities(model.classifier, features);
      const classes = model.classifier.classes;
      const normalIndex = classes.indexOf("normal");
      let best = -1;
      probabilities.forEach((p, index) => {
        if (index !== normalIndex && (best < 0 || p > probabilities[best])) best = index;
      });
      return { probability: applyIsotonic(model.calibration, 1 - probabilities[normalIndex]), fault: classes[best], source: "classifier" };
    }
    finding(model, window2, score) {
      const drivers = explain(model, window2.features);
      const name = FAULT_NAMES[score.fault] ?? "unusual flight behaviour";
      const calibrated = score.source === "classifier";
      const evidence = [
        calibrated ? { signal: "ml.fault_probability", value: score.probability, unit: "probability", threshold: model.decision_threshold, description: `Calibrated on past flights, from the last 5 s (model ${model.version})` } : { signal: "ml.anomaly_probability", value: score.probability, unit: "probability", threshold: model.normal_model.threshold, description: `How unlike normal flight this is; not a probability (model ${model.version})` },
        ...drivers.map(({ name: feature, value, typical }) => ({
          signal: `ml.feature.${feature}`,
          value,
          unit: FEATURE_LABELS[feature].unit,
          typical,
          description: "Compared with normal flights of this aircraft type"
        }))
      ];
      const because = drivers.map((driver) => FEATURE_LABELS[driver.name].label.toLowerCase()).join(", ");
      return {
        status: "active",
        key: `ml-${score.fault}`,
        faultType: FAULT_TYPES[score.fault] ?? "ML_FLIGHT_ANOMALY",
        severity: score.probability >= 0.9 ? "warning" : "caution",
        confidence: calibrated ? score.probability : 0.5,
        message: `Possible ${name}${because ? `: unusual ${because}` : ""}`,
        evidence,
        suggestedAction: "Cross-check with the rule-based findings and the graphs; land safely for inspection if it persists"
      };
    }
  };
  function explain(model, features) {
    const used = new Set(model.classifier?.feature_indices ?? model.normal_model.feature_indices);
    return FEATURE_NAMES.flatMap((name, index) => {
      const value = features[index];
      if (!used.has(index) || value === null || !Number.isFinite(value)) return [];
      const typical = model.explanation.median[index];
      return [{ name, value, typical, z: Math.abs(value - typical) / model.explanation.scale[index] }];
    }).sort((a, b) => b.z - a.z).slice(0, 3);
  }

  // apps/live-viewer/src/analysis/models/v2/approved.ts
  var APPROVED_FAULT_MODELS = [];

  // apps/live-viewer/src/analysis/default-detectors.ts
  function createDefaultFaultDetectors() {
    return [
      new BatteryFaultDetector(),
      new GpsFaultDetector(),
      new CommunicationFaultDetector(),
      new VibrationFaultDetector(),
      new AttitudeFaultDetector(),
      new AltitudeLossFaultDetector(),
      new EkfFaultDetector(),
      new SensorStalenessFaultDetector(),
      new MotorImbalanceFaultDetector(),
      new TemperatureFaultDetector(),
      new StatusTextFaultDetector(),
      // v2 per-family models; only fault classes that passed the release gate alert.
      new FaultModelDetector(APPROVED_FAULT_MODELS)
    ];
  }

  // apps/live-viewer/src/analysis/fault-presentation.ts
  var AI_CHECK = "Compare with the graphs and other findings at this time";
  var GUIDES = {
    BATTERY_VOLTAGE_LOW: {
      title: "Battery low",
      what: "Battery voltage is below the safe level.",
      now: ["Head back and land soon", "Avoid fast climbs and hard manoeuvres"],
      fix: ["Fully charge the battery before the next flight", "Check battery health if this happened early in the flight"]
    },
    BATTERY_VOLTAGE_CRITICAL: {
      title: "Battery critically low",
      what: "The battery may cut out soon and the aircraft could fall.",
      now: ["Land immediately at the nearest safe spot"],
      fix: ["Do not reuse this battery until it is checked", "Review the low-battery failsafe settings"]
    },
    BATTERY_VOLTAGE_RAPID_DROP: {
      title: "Battery draining fast",
      what: "Voltage is falling quickly: a weak cell, loose connector or very high load.",
      now: ["Reduce throttle and land soon"],
      fix: ["Check battery cells and connectors", "Check for a motor or propeller drawing too much power"]
    },
    GPS_FIX_INVALID: {
      title: "GPS position lost",
      what: "The aircraft does not know where it is, so position hold and return-home will not work.",
      now: ["Switch to a non-GPS mode if the aircraft drifts", "Fly back by sight and land"],
      fix: ["Check the GPS antenna and cable", "Fly with a clear view of the sky"]
    },
    GPS_SATELLITES_LOW: {
      title: "Few GPS satellites",
      what: "Too few satellites for a reliable position, so the aircraft may drift.",
      now: ["Avoid auto missions and return-home", "Keep extra distance from obstacles"],
      fix: ["Wait for a strong GPS lock before take-off", "Keep the GPS away from other electronics"]
    },
    GPS_ACCURACY_POOR: {
      title: "GPS accuracy poor",
      what: "The reported position is uncertain, so the aircraft may drift.",
      now: ["Keep extra distance from obstacles", "Avoid GPS-dependent modes until it improves"],
      fix: ["Check for radio interference near the GPS", "Fly with a clear view of the sky"]
    },
    EKF_VARIANCE_HIGH: {
      title: "Navigation unreliable",
      what: "Position and heading estimates disagree, often from GPS, compass or vibration trouble.",
      now: ["Switch to a non-GPS mode if the aircraft drifts", "Land soon"],
      fix: ["Calibrate the compass", "Check GPS quality and vibration levels"]
    },
    EKF_HEALTH_CRITICAL: {
      title: "Navigation failing",
      what: "The flight controller can no longer trust its position, so control may be lost.",
      now: ["Switch to a manual mode and land now"],
      fix: ["Do not fly until GPS, compass and IMU are checked", "Recalibrate the sensors"]
    },
    VIBRATION_EXCESSIVE: {
      title: "High vibration",
      what: "Strong vibration can confuse the sensors and cause drift.",
      now: ["Fly gently and land soon"],
      fix: ["Check propellers for damage and balance", "Tighten motors and frame; check the flight controller mounting"]
    },
    VIBRATION_CRITICAL: {
      title: "Severe vibration",
      what: "Vibration is high enough to cause loss of control.",
      now: ["Land now"],
      fix: ["Replace damaged propellers", "Inspect motors, bearings and frame for loose parts"]
    },
    IMU_CLIPPING: {
      title: "Motion sensor overloaded",
      what: "Vibration exceeds the accelerometer range, so readings are being lost.",
      now: ["Fly gently and land soon"],
      fix: ["Improve vibration damping under the flight controller", "Balance or replace the propellers"]
    },
    MOTOR_ESC_IMBALANCE: {
      title: "Motors unbalanced",
      what: "One motor is working much harder than the others: possible damaged propeller, motor or ESC.",
      now: ["Land soon and avoid hard manoeuvres"],
      fix: ["Check propellers for damage", "Check every motor spins freely; check ESC wiring"]
    },
    MOTOR_IMBALANCE_CRITICAL: {
      title: "Motor failure risk",
      what: "One motor is far out of balance and may fail.",
      now: ["Land now"],
      fix: ["Inspect motors, propellers and ESCs before flying again"]
    },
    ATTITUDE_TRACKING_ERROR: {
      title: "Not following controls",
      what: "The aircraft is not tilting as commanded: possible tuning, motor or load problem.",
      now: ["Fly gently and land soon"],
      fix: ["Check motors, propellers and payload balance", "Review the PID tuning"]
    },
    ATTITUDE_TRACKING_CRITICAL: {
      title: "Losing control",
      what: "The aircraft is badly failing to hold its commanded angle.",
      now: ["Reduce stick inputs and land now"],
      fix: ["Do not fly until the cause is found", "Check motors, propellers and tuning"]
    },
    ALTITUDE_LOSS_HIGH_THROTTLE: {
      title: "Sinking at high throttle",
      what: "Height is dropping despite high throttle: low power, heavy load or a motor problem.",
      now: ["Stop forward flight and land soon"],
      fix: ["Check weight against motor and propeller capacity", "Check the battery and motors"]
    },
    ALTITUDE_LOSS_CRITICAL: {
      title: "Falling despite high throttle",
      what: "Rapid height loss at high throttle; the aircraft may not stay airborne.",
      now: ["Level out and land now"],
      fix: ["Check motors, propellers and battery before flying again", "Reduce payload weight"]
    },
    ATTITUDE_SENSOR_MISSING: {
      title: "Attitude data lost",
      what: "Orientation updates have stopped; the flight controller or link may have failed.",
      now: ["Switch to a safe mode and land now"],
      fix: ["Check flight controller power and wiring"]
    },
    ATTITUDE_SENSOR_FROZEN: {
      title: "Attitude data frozen",
      what: "Orientation values are not changing, so a sensor may be stuck.",
      now: ["Fly gently and land soon"],
      fix: ["Check the IMU and recalibrate it"]
    },
    TELEMETRY_TIMEOUT: {
      title: "Telemetry lost",
      what: "No data is arriving from the aircraft.",
      now: ["Check the radio or cable connection", "Expect the link-loss failsafe to trigger"],
      fix: ["Check antennas, range and radio settings"]
    },
    HEARTBEAT_TIMEOUT: {
      title: "Aircraft not responding",
      what: "The aircraft heartbeat has stopped arriving.",
      now: ["Check the connection and the aircraft status"],
      fix: ["Check the telemetry radio and cables"]
    },
    BATTERY_TEMPERATURE_HIGH: {
      title: "Battery hot",
      what: "A hot battery loses power and can be damaged.",
      now: ["Reduce load and land soon"],
      fix: ["Let it cool; do not charge it while hot", "Check the battery for swelling"]
    },
    BATTERY_TEMPERATURE_CRITICAL: {
      title: "Battery overheating",
      what: "The battery is dangerously hot and could fail or catch fire.",
      now: ["Land now and keep clear of the battery"],
      fix: ["Do not reuse the battery if it is swollen or damaged"]
    },
    ESC_TEMPERATURE_HIGH: {
      title: "ESC hot",
      what: "Motor controllers are hot and may reduce power or shut down.",
      now: ["Reduce load and land soon"],
      fix: ["Improve cooling around the ESCs", "Check for a stiff or overloaded motor"]
    },
    ESC_TEMPERATURE_CRITICAL: {
      title: "ESC overheating",
      what: "Motor controllers are close to shutting down.",
      now: ["Land now"],
      fix: ["Improve ESC cooling and check motors before flying again"]
    },
    IMU_TEMPERATURE_HIGH: {
      title: "Flight controller hot",
      what: "Sensor readings can drift when the flight controller overheats.",
      now: ["Land soon"],
      fix: ["Improve airflow around the flight controller"]
    },
    IMU_TEMPERATURE_CRITICAL: {
      title: "Flight controller overheating",
      what: "Sensor readings may become unreliable.",
      now: ["Land now"],
      fix: ["Improve flight controller cooling before flying again"]
    },
    VEHICLE_EMERGENCY_STATE: {
      title: "Aircraft in emergency",
      what: "The flight controller reports an emergency or flight termination.",
      now: ["Follow your emergency procedure and land now"],
      fix: ["Check the aircraft messages in the log for the cause"]
    },
    VEHICLE_CRITICAL_STATE: {
      title: "Aircraft in failsafe",
      what: "The flight controller reports a critical state, usually a failsafe.",
      now: ["Let the failsafe act, or land manually as soon as safe"],
      fix: ["Check the log messages to see which failsafe triggered"]
    },
    IMPORTANT_STATUS_TEXT: {
      title: "Warning from aircraft",
      what: "",
      now: ["Read the message and act on it"],
      fix: ["Look up this message in your autopilot documentation"]
    },
    ML_FLIGHT_ANOMALY: {
      title: "Unusual flight behaviour",
      what: "The AI noticed flight data unlike normal flight.",
      now: ["Watch the aircraft closely", "Land if other warnings appear"],
      fix: [AI_CHECK]
    },
    ML_ENGINE_FAILURE: {
      title: "Possible engine failure",
      what: "The AI sees airspeed, climb and control behaviour like a lost engine or motor.",
      now: ["Keep the nose down enough to hold airspeed", "Pick a landing spot within gliding distance"],
      fix: [AI_CHECK, "Check the motor, ESC, propeller and power wiring"]
    },
    ML_CONTROL_SURFACE_FAILURE: {
      title: "Possible control-surface failure",
      what: "The aircraft is not responding to aileron, elevator or rudder commands as expected.",
      now: ["Avoid sharp turns and large inputs", "Fly gently and land soon"],
      fix: [AI_CHECK, "Check servos, linkages, hinges and servo power"]
    },
    ML_NAVIGATION_ANOMALY: {
      title: "Possible navigation fault",
      what: "Position or height estimates behave like a GPS, barometer or estimator fault.",
      now: ["Watch for drift or height changes", "Switch to a non-GPS mode if the aircraft wanders"],
      fix: [AI_CHECK, "Check GPS, compass, barometer and any vision or position sensor"]
    },
    ML_MECHANICAL_ANOMALY: {
      title: "Possible mechanical fault",
      what: "Motion and motor outputs look like a damaged propeller, loose part or failing motor.",
      now: ["Fly gently and land soon"],
      fix: [AI_CHECK, "Check propellers, motors and frame for damage or looseness"]
    }
  };
  var MESSAGE_GUIDES = [
    [/^(pre)?arm:/i, {
      title: "Not ready to fly",
      what: "A pre-flight check failed.",
      urgency: "Do not take off until this is fixed.",
      now: ["Fix the problem named in the message"],
      fix: ["Fix the problem named in the message"]
    }],
    [/crash[_ ]?dump/i, {
      title: "Flight controller crashed earlier",
      what: "It saved an error report from an internal software crash.",
      now: ["Land and do not take off again"],
      fix: ["Update the flight controller firmware", "Send the crash report to your autopilot support"]
    }],
    [/crash/i, {
      title: "Crash detected",
      what: "The flight controller thinks the aircraft has crashed.",
      now: ["Disarm the motors", "Keep clear until the propellers stop"],
      fix: ["Inspect the whole aircraft before flying again"]
    }],
    [/battery/i, {
      title: "Battery warning",
      what: "The aircraft reports low battery power.",
      now: ["Land at the nearest safe spot"],
      fix: ["Check the battery and its connector", "Review the low-battery failsafe settings"]
    }],
    [/(radio|throttle|rc|short|long)\b.*failsafe/i, {
      title: "Remote control signal lost",
      what: "The aircraft lost the pilot\u2019s radio and started its safety action.",
      now: ["Check the transmitter is on", "Be ready for the aircraft to return or land by itself"],
      fix: ["Check transmitter, receiver and antennas", "Do a range check"]
    }],
    [/(gcs|ground station).*failsafe/i, {
      title: "Ground station link lost",
      what: "The aircraft lost contact with the ground station and started its safety action.",
      now: ["Check the telemetry link", "Be ready to take manual control"],
      fix: ["Check the telemetry radio, antennas and range"]
    }],
    [/thrust loss/i, {
      title: "Not enough lift",
      what: "A motor is at full power but the aircraft is not holding its height.",
      now: ["Level out and land now"],
      fix: ["Check motors, propellers and ESCs", "Reduce payload weight"]
    }],
    [/gps/i, {
      title: "GPS problem",
      what: "The aircraft reports that its GPS position is not reliable.",
      now: GUIDES.GPS_FIX_INVALID.now,
      fix: GUIDES.GPS_FIX_INVALID.fix
    }],
    [/ekf/i, {
      title: "Navigation warning",
      what: "The aircraft reports a problem with its position or heading estimate.",
      now: GUIDES.EKF_VARIANCE_HIGH.now,
      fix: GUIDES.EKF_VARIANCE_HIGH.fix
    }]
  ];
  var SIGNALS = {
    "gps.fix_type": "GPS fix",
    "gps.satellites": "Satellites",
    "gps.hdop": "GPS HDOP",
    "battery.voltage_v": "Battery voltage",
    "battery.drop_rate_vps": "Voltage drop rate",
    "battery.voltage_drop_v_per_s": "Voltage drop rate",
    "battery.temperature_c": "Battery temperature",
    "vibration.peak_mps2": "Peak vibration",
    "imu.clipping_total": "Clipping events",
    "ekf.maximum_variance": "Navigation error level",
    "ekf.error_flags": "EKF error flags",
    "velocity.descent_mps": "Descent rate",
    "throttle.pct": "Throttle",
    "motor.maximum_rpm_deviation_ratio": "Motor speed difference",
    "motor.mean_rpm": "Average motor speed",
    "attitude.roll_error_rad": "Roll error",
    "attitude.pitch_error_rad": "Pitch error",
    "sensor.attitude_age_ms": "Time without attitude data",
    "sensor.attitude_unchanged_ms": "Time unchanged",
    "communication.telemetry_age_ms": "Time without data",
    "communication.heartbeat_age_ms": "Time without heartbeat",
    "flight.system_status": "System status",
    "status.severity": "Message severity",
    "ml.anomaly_probability": "AI anomaly score",
    "ml.simulated_pattern_probability": "AI pattern match",
    "ml.fault_probability": "Chance of a fault",
    ...Object.fromEntries(Object.entries(FEATURE_LABELS).map(([name, { label }]) => [`ml.feature.${name}`, label]))
  };
  var URGENCY = {
    "in-flight": {
      info: "No action needed; keep an eye on it.",
      caution: "Keep flying carefully and be ready to land.",
      warning: "Land as soon as it is safe.",
      critical: "Land now. This is an emergency."
    },
    "post-flight": {
      info: "No action needed.",
      caution: "Check this before the next flight.",
      warning: "Fix this before the next flight.",
      critical: "Do not fly again until this is fixed."
    }
  };
  function presentFaultNotification(fault, context = "in-flight") {
    const isMachineLearned = fault.detectorId.includes("ml") || fault.detectorId.includes("anomaly") || fault.faultType.startsWith("ML_");
    const isMessage = fault.faultType === "IMPORTANT_STATUS_TEXT";
    const guide = (isMessage ? MESSAGE_GUIDES.find(([pattern]) => pattern.test(fault.message))?.[1] : void 0) ?? GUIDES[fault.faultType];
    const evidence = fault.evidence.map((item) => ({ ...item, label: SIGNALS[item.signal] ?? humanize(item.signal), text: formatEvidence(item) }));
    const probability = evidence.find((item) => item.signal === "ml.fault_probability")?.value;
    const summary = isMessage ? `${guide.what} Message: \u201C${fault.message}\u201D`.trim() : guide?.what || fault.message;
    const actions = guide ? context === "in-flight" ? guide.now : guide.fix : splitActions(fault.suggestedAction);
    return {
      title: guide?.title ?? humanize(fault.faultType),
      summary,
      reading: formatReading(evidence.find((item) => item.signal.startsWith("ml.feature.")) ?? evidence[0]),
      urgencyLabel: context === "in-flight" ? "Do now" : "Next step",
      urgency: guide?.urgency ?? URGENCY[context][fault.severity],
      actions: [...new Set(actions)].slice(0, 3),
      note: isMachineLearned ? "AI estimate, not a confirmed fault. Check the data before repairing anything." : void 0,
      evidence,
      certainty: !isMachineLearned ? isMessage || fault.detectorId === "vehicle-status" ? "Reported by the aircraft" : "Measured against a fixed safety limit" : probability !== void 0 ? `AI estimate: ${Math.round(probability * 100)}% chance of a fault` : "AI hint: unusual data, chance of a fault not known",
      sourceLabel: isMachineLearned ? "AI advisory" : "Safety rule",
      isMachineLearned
    };
  }
  var MINIMUM_SIGNALS = /* @__PURE__ */ new Set(["gps.fix_type", "gps.satellites", "battery.voltage_v"]);
  var CONDITION_SIGNALS = /* @__PURE__ */ new Set(["throttle.pct", "motor.mean_rpm"]);
  var CODE_SIGNALS = /* @__PURE__ */ new Set(["ekf.error_flags", "status.severity", "flight.system_status"]);
  var GPS_FIXES = ["none", "none", "2D only", "3D"];
  function formatReading(item) {
    return !item || CODE_SIGNALS.has(item.signal) || item.signal.startsWith("ml.anomaly") ? void 0 : `${item.label} ${item.text}`;
  }
  function formatEvidence(item) {
    const value = formatValue(item, item.value);
    if (item.typical !== void 0) return `${value} (normally about ${formatValue(item, item.typical)})`;
    if (item.threshold === void 0 || CONDITION_SIGNALS.has(item.signal) || CODE_SIGNALS.has(item.signal)) return value;
    const word = item.signal.startsWith("ml.") ? "alert level" : MINIMUM_SIGNALS.has(item.signal) ? "minimum" : "limit";
    return `${value} (${word} ${formatValue(item, item.threshold)})`;
  }
  function formatValue({ signal, unit }, value) {
    if (signal === "gps.fix_type") return GPS_FIXES[value] ?? "3D";
    if (unit === "probability" || unit === "ratio" && !/hdop|ekf/.test(signal)) return `${Math.round(value * 100)}%`;
    if (unit === "rad" || unit === "rad/s") return `${round(value * 180 / Math.PI)}\xB0${unit === "rad/s" ? "/s" : ""}`;
    if (unit === "ms") return `${round(value / 1e3)} s`;
    if (unit === "us") return `${round(value)} \xB5s`;
    if (!unit || ["enum", "count", "variance", "ratio", "bitmask"].includes(unit)) return `${round(value)}`;
    return unit === "%" || unit === "\xB0C" ? `${round(value)}${unit}` : `${round(value)} ${unit}`;
  }
  function round(value) {
    return String(Number(value.toFixed(Math.abs(value) < 100 ? 2 : 1)));
  }
  function splitActions(value) {
    return value.split(/;|\.(?:\s+|$)/).map((item) => item.trim()).filter(Boolean).map((item) => `${item[0].toUpperCase()}${item.slice(1)}`);
  }
  function humanize(value) {
    const text = value.replace(/^ML_/, "").replace(/[._-]+/g, " ").replace(/\b(?:mps2|radps|pct|vps)\b/gi, "").replace(/\s+/g, " ").trim().toLowerCase();
    return text ? `${text[0].toUpperCase()}${text.slice(1)}` : "Safety warning";
  }

  // apps/saved-log-viewer/ai-entry.ts
  var numberValue = (record, ...names) => {
    for (const name of names) {
      const value = record.values[name];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
    return void 0;
  };
  var put = (values, units, key, value, unit) => {
    if (value !== void 0 && Number.isFinite(value)) {
      values[key] = value;
      units[key] = unit;
    }
  };
  var EXPECTED_DATAFLASH_SIGNALS = {
    BAT: ["battery.voltage_v", "battery.current_a", "battery.temperature_c"],
    CURR: ["battery.voltage_v", "battery.current_a", "battery.temperature_c"],
    GPS: ["gps.fix_type", "gps.satellites", "gps.hdop", "gps.ground_speed_mps", "position.altitude_m", "velocity.down_mps"],
    GPS2: ["gps.fix_type", "gps.satellites", "gps.hdop", "gps.ground_speed_mps", "position.altitude_m", "velocity.down_mps"],
    ATT: ["attitude.roll_rad", "attitude.pitch_rad", "attitude.yaw_rad", "attitude.target_roll_rad", "attitude.target_pitch_rad", "attitude.target_yaw_rad", "attitude.error_rp_deg", "attitude.error_yaw_deg"],
    VIBE: ["vibration.x_mps2", "vibration.y_mps2", "vibration.z_mps2", "imu.clipping_0", "imu.clipping_1", "imu.clipping_2"],
    CTUN: ["throttle.pct", "velocity.climb_mps"],
    BARO: ["position.altitude_m", "barometer.pressure_pa", "barometer.temperature_c", "velocity.climb_mps"],
    MAG: ["magnetometer.x_milligauss", "magnetometer.y_milligauss", "magnetometer.z_milligauss"],
    RSSI: ["radio.rssi", "radio.link_quality"],
    RCOU: [],
    ARSP: ["speed.air_mps"],
    XKF1: ["velocity.north_mps", "velocity.east_mps", "velocity.down_mps"],
    NKF1: ["velocity.north_mps", "velocity.east_mps", "velocity.down_mps"],
    IMU: ["imu.xacc_mps2", "imu.yacc_mps2", "imu.zacc_mps2", "imu.xgyro_radps", "imu.ygyro_radps", "imu.zgyro_radps", "imu.temperature_c"],
    EKF: ["ekf.velocity_variance", "ekf.position_variance", "ekf.height_variance", "ekf.compass_variance", "ekf.flags"],
    XKF4: ["ekf.velocity_variance", "ekf.position_variance", "ekf.height_variance", "ekf.compass_variance", "ekf.flags"],
    NKF4: ["ekf.velocity_variance", "ekf.position_variance", "ekf.height_variance", "ekf.compass_variance", "ekf.flags"],
    MSG: ["status.severity", "status.text"],
    ERR: ["status.severity", "status.text"]
  };
  var degreesToRadians = (degrees) => degrees === void 0 ? void 0 : degrees * Math.PI / 180;
  var MAV_AUTOPILOT_ARDUPILOTMEGA = 3;
  var BUILD_MAV_TYPES = { 1: 10, 2: 2, 3: 1, 4: 2, 7: 12 };
  var FIRMWARE_MAV_TYPES = [[/^ArduPlane\b/i, 1], [/^ArduCopter\b/i, 2], [/^ArduRover\b/i, 10], [/^ArduSub\b/i, 12]];
  var MAV_TYPE_FAMILIES = { 1: "fixed_wing", 2: "multicopter", 10: "ground_rover", 12: "submersible", 20: "vtol_hybrid" };
  var ERROR_SUBSYSTEMS = {
    1: "Main loop error",
    2: "Radio receiver error",
    3: "Compass error",
    5: "Radio failsafe",
    6: "Battery failsafe",
    7: "GPS failsafe",
    8: "Ground station failsafe",
    9: "Fence failsafe",
    10: "Flight mode change failed",
    11: "GPS glitch",
    12: "Crash detected",
    13: "Flip error",
    15: "Parachute error",
    16: "EKF check failed",
    17: "EKF failsafe",
    18: "Barometer error",
    19: "CPU failsafe",
    20: "Air traffic failsafe",
    21: "Terrain data error",
    22: "Navigation error",
    23: "Terrain failsafe",
    24: "EKF switched to another sensor set",
    25: "Thrust loss",
    26: "Sensor failsafe",
    27: "Leak failsafe",
    28: "Pilot input error",
    29: "Vibration failsafe",
    30: "Internal software error",
    31: "Dead-reckoning failsafe"
  };
  var ERRORS_WITHOUT_RESOLVED_CODE = /* @__PURE__ */ new Set([10, 24]);
  var DataFlashTelemetryAdapter = class {
    constructor() {
      __publicField(this, "phase", "unknown");
      __publicField(this, "escRpm", /* @__PURE__ */ new Map());
      __publicField(this, "frame", {});
      __publicField(this, "firmwareMavType");
      __publicField(this, "quadPlane", false);
      __publicField(this, "identity");
    }
    normalize(record) {
      const values = {};
      const units = {};
      const textValues = {};
      const name = record.name.toUpperCase();
      const instance = record.instance ?? numberValue(record, "Instance", "I", "IMU") ?? 0;
      if (name === "PARM") {
        const parameterName = record.values.Name ?? record.values.Param;
        const parameterValue = numberValue(record, "Value", "Val");
        if (typeof parameterName === "string" && parameterValue !== void 0) {
          const key = parameterName.replace(/\0/g, "").trim().toUpperCase();
          if (key === "FRAME_CLASS") this.frame.frameClass = parameterValue;
          else if (key === "FRAME_TYPE") this.frame.frameType = parameterValue;
          else if (key === "Q_FRAME_CLASS") this.frame.vtolFrameClass = parameterValue;
          else if (key === "Q_FRAME_TYPE") this.frame.vtolFrameType = parameterValue;
          else if (key === "Q_ENABLE") this.quadPlane = parameterValue === 1;
          else Object.assign(values, batteryLimitValues(key, parameterValue));
        }
      } else if (name === "BAT" || name === "CURR") {
        const index = Number(record.instance ?? numberValue(record, "Instance", "Inst") ?? 0);
        if (index > 0) values["battery.index"] = index;
        put(values, units, "battery.voltage_v", numberValue(record, "Volt", "Voltage"), "V");
        put(values, units, "battery.current_a", numberValue(record, "Curr", "Current"), "A");
        put(values, units, "battery.temperature_c", numberValue(record, "Temp"), "\xB0C");
      } else if (name === "GPS" || name === "GPS2") {
        put(values, units, "gps.fix_type", numberValue(record, "Status"), "enum");
        put(values, units, "gps.satellites", numberValue(record, "NSats", "Sats"), "count");
        const hdop = numberValue(record, "HDop");
        put(values, units, "gps.hdop", hdop !== void 0 && hdop > 20 ? hdop / 100 : hdop, "ratio");
        put(values, units, "gps.ground_speed_mps", numberValue(record, "Spd"), "m/s");
        put(values, units, "position.altitude_m", numberValue(record, "Alt"), "m");
        put(values, units, "velocity.down_mps", numberValue(record, "VZ"), "m/s");
        const speed = numberValue(record, "Spd");
        if ((speed ?? 0) > 1) this.phase = "flying";
      } else if (name === "ATT") {
        const radians = Math.PI / 180;
        put(values, units, "attitude.roll_rad", numberValue(record, "Roll") * radians, "rad");
        put(values, units, "attitude.pitch_rad", numberValue(record, "Pitch") * radians, "rad");
        put(values, units, "attitude.yaw_rad", numberValue(record, "Yaw") * radians, "rad");
        put(values, units, "attitude.target_roll_rad", numberValue(record, "DesRoll", "RollDes") * radians, "rad");
        put(values, units, "attitude.target_pitch_rad", numberValue(record, "DesPitch", "PitchDes") * radians, "rad");
        put(values, units, "attitude.target_yaw_rad", numberValue(record, "DesYaw", "YawDes") * radians, "rad");
        put(values, units, "attitude.error_rp_deg", numberValue(record, "ErrRP"), "deg");
        put(values, units, "attitude.error_yaw_deg", numberValue(record, "ErrYaw"), "deg");
      } else if (name === "VIBE") {
        put(values, units, "vibration.x_mps2", numberValue(record, "VibeX"), "m/s\xB2");
        put(values, units, "vibration.y_mps2", numberValue(record, "VibeY"), "m/s\xB2");
        put(values, units, "vibration.z_mps2", numberValue(record, "VibeZ"), "m/s\xB2");
        put(values, units, "imu.clipping_0", numberValue(record, "Clip0", "Clip"), "count");
        put(values, units, "imu.clipping_1", numberValue(record, "Clip1"), "count");
        put(values, units, "imu.clipping_2", numberValue(record, "Clip2"), "count");
      } else if (name === "CTUN") {
        const throttle = numberValue(record, "ThO", "ThrOut");
        put(values, units, "throttle.pct", throttle !== void 0 && throttle <= 1.5 ? throttle * 100 : throttle, "%");
        const climb = numberValue(record, "CRt", "ClimbRate");
        put(values, units, "velocity.climb_mps", climb !== void 0 && Math.abs(climb) > 30 ? climb / 100 : climb, "m/s");
        if ((throttle ?? 0) > 0.2) this.phase = "flying";
        put(values, units, "attitude.target_roll_rad", degreesToRadians(numberValue(record, "NavRoll")), "rad");
        put(values, units, "attitude.target_pitch_rad", degreesToRadians(numberValue(record, "NavPitch")), "rad");
      } else if (name === "BARO") {
        put(values, units, "position.altitude_m", numberValue(record, "Alt"), "m");
        put(values, units, "barometer.pressure_pa", numberValue(record, "Press"), "Pa");
        put(values, units, "barometer.temperature_c", numberValue(record, "Temp"), "\xB0C");
        const climb = numberValue(record, "CRt");
        put(values, units, "velocity.climb_mps", climb !== void 0 && Math.abs(climb) > 30 ? climb / 100 : climb, "m/s");
      } else if (name === "MAG") {
        put(values, units, "magnetometer.x_milligauss", numberValue(record, "MagX"), "mG");
        put(values, units, "magnetometer.y_milligauss", numberValue(record, "MagY"), "mG");
        put(values, units, "magnetometer.z_milligauss", numberValue(record, "MagZ"), "mG");
      } else if (name === "RSSI") {
        put(values, units, "radio.rssi", numberValue(record, "RXRSSI"), "dBm");
        put(values, units, "radio.link_quality", numberValue(record, "RXLQ"), "%");
      } else if (name === "RCOU") {
        for (let channel = 1; channel <= 16; channel += 1) {
          const pulse = numberValue(record, `C${channel}`);
          if (pulse !== void 0 && pulse > 0) put(values, units, `actuator.output_${channel}_us`, pulse, "us");
        }
      } else if (name === "ARSP") {
        if (instance === 0) put(values, units, "speed.air_mps", numberValue(record, "Airspeed"), "m/s");
      } else if (name === "XKF1" || name === "NKF1") {
        if (instance === 0) {
          put(values, units, "velocity.north_mps", numberValue(record, "VN"), "m/s");
          put(values, units, "velocity.east_mps", numberValue(record, "VE"), "m/s");
          put(values, units, "velocity.down_mps", numberValue(record, "VD"), "m/s");
          put(values, units, "position.north_m", numberValue(record, "PN"), "m");
          put(values, units, "position.east_m", numberValue(record, "PE"), "m");
          put(values, units, "position.down_m", numberValue(record, "PD"), "m");
        }
      } else if (name === "RATE") {
        for (const [axis, field] of [["roll", "R"], ["pitch", "P"], ["yaw", "Y"]]) {
          put(values, units, `attitude.${axis}speed_rad_per_s`, degreesToRadians(numberValue(record, field)), "rad/s");
          put(values, units, `attitude.target_${axis}speed_rad_per_s`, degreesToRadians(numberValue(record, `${field}Des`)), "rad/s");
        }
      } else if (name === "PSCN" || name === "PSCE" || name === "PSCD") {
        const axis = name[3];
        put(values, units, `position.target_${{ N: "north", E: "east", D: "down" }[axis]}_m`, numberValue(record, `TP${axis}`), "m");
      } else if (name === "IMU" && instance > 0) {
      } else if (name === "IMU") {
        put(values, units, "imu.xacc_mps2", numberValue(record, "AccX"), "m/s\xB2");
        put(values, units, "imu.yacc_mps2", numberValue(record, "AccY"), "m/s\xB2");
        put(values, units, "imu.zacc_mps2", numberValue(record, "AccZ"), "m/s\xB2");
        put(values, units, "imu.xgyro_radps", numberValue(record, "GyrX", "GyroX"), "rad/s");
        put(values, units, "imu.ygyro_radps", numberValue(record, "GyrY", "GyroY"), "rad/s");
        put(values, units, "imu.zgyro_radps", numberValue(record, "GyrZ", "GyroZ"), "rad/s");
        put(values, units, "imu.temperature_c", numberValue(record, "T", "Temp"), "\xB0C");
      } else if (name === "ESC") {
        const rpm = numberValue(record, "RPM");
        if (rpm !== void 0) this.escRpm.set(instance, rpm);
        for (const [motor, latestRpm] of this.escRpm) put(values, units, `esc.${motor}.rpm`, latestRpm, "rpm");
        put(values, units, `esc.${instance}.temperature_c`, numberValue(record, "Temp"), "\xB0C");
      } else if (name === "XKF4" || name === "NKF4" || name === "EKF") {
        put(values, units, "ekf.velocity_variance", numberValue(record, "SV", "VelVar"), "variance");
        put(values, units, "ekf.position_variance", numberValue(record, "SP", "PosVar"), "variance");
        put(values, units, "ekf.height_variance", numberValue(record, "SH", "HgtVar"), "variance");
        put(values, units, "ekf.compass_variance", numberValue(record, "SM", "MagVar"), "variance");
        put(values, units, "ekf.flags", numberValue(record, "FS", "Flags"), "bitmask");
      } else if (name === "VER") {
        const build = numberValue(record, "BU");
        if (build !== void 0 && BUILD_MAV_TYPES[build] !== void 0) this.firmwareMavType = BUILD_MAV_TYPES[build];
      } else if (name === "MSG") {
        const message = record.values.Message ?? record.values.Msg;
        if (typeof message === "string") {
          textValues["status.text"] = message;
          this.firmwareMavType ?? (this.firmwareMavType = FIRMWARE_MAV_TYPES.find(([pattern]) => pattern.test(message.trim()))?.[1]);
        }
        values["status.severity"] = 4;
        units["status.severity"] = "enum";
      } else if (name === "ERR") {
        const subsystem = numberValue(record, "Subsys") ?? -1;
        const code = numberValue(record, "ECode") ?? -1;
        const resolved = code === 0 && !ERRORS_WITHOUT_RESOLVED_CODE.has(subsystem);
        const label = ERROR_SUBSYSTEMS[subsystem] ?? "Flight controller error";
        textValues["status.text"] = resolved ? `${label}: resolved` : `${label} (error ${subsystem}/${code})`;
        values["status.severity"] = resolved ? 6 : 2;
        units["status.severity"] = "enum";
      }
      const availability = {};
      for (const signal of EXPECTED_DATAFLASH_SIGNALS[name] ?? []) {
        availability[signal] = Object.hasOwn(values, signal) || Object.hasOwn(textValues, signal);
      }
      for (const signal of Object.keys(values)) availability[signal] = true;
      for (const signal of Object.keys(textValues)) availability[signal] = true;
      const qualityFlags = Object.fromEntries(
        Object.entries(availability).filter(([, available]) => !available).map(([signal]) => [signal, ["missing_or_invalid"]])
      );
      return {
        timestampMs: record.timestampMs,
        source: "dataflash",
        values,
        units,
        textValues,
        availability,
        ...Object.keys(qualityFlags).length > 0 ? { qualityFlags } : {},
        ...Object.keys(this.frame).length > 0 ? { frame: { ...this.frame } } : {},
        ...this.vehicle() ? { vehicle: this.vehicle() } : {},
        flightPhase: this.phase
      };
    }
    vehicle() {
      if (this.firmwareMavType === void 0) return void 0;
      const mavType = this.firmwareMavType === 1 && this.quadPlane ? 20 : this.firmwareMavType;
      if (this.identity?.mavType !== mavType) {
        this.identity = Object.freeze({ systemId: 1, componentId: 1, mavType, autopilot: MAV_AUTOPILOT_ARDUPILOTMEGA, family: MAV_TYPE_FAMILIES[mavType] ?? "unknown" });
      }
      return this.identity;
    }
  };
  function normalizeDataFlashRecords(records) {
    if (!Array.isArray(records) || records.length === 0) throw new Error("The BIN file contains no timestamped DataFlash records.");
    let isSorted = true;
    for (let i = 0; i < records.length; i++) {
      const t = records[i]?.timestampMs;
      if (!Number.isFinite(t) || t < 0) throw new Error("The BIN file contains an invalid record timestamp.");
      if (isSorted && i > 0 && t < records[i - 1].timestampMs) isSorted = false;
    }
    const adapter = new DataFlashTelemetryAdapter();
    if (isSorted) {
      return records.map((record) => adapter.normalize(record));
    }
    return records.map((record, index) => ({ record, index })).sort((a, b) => a.record.timestampMs - b.record.timestampMs || a.index - b.index).map(({ record }) => adapter.normalize(record));
  }
  function analyzeDataFlashRecords(records) {
    const engine = new FaultDetectionEngine(createDefaultFaultDetectors());
    const faults = /* @__PURE__ */ new Map();
    engine.onFaultEvent((event) => faults.set(event.fault.id, { ...event.fault, evidence: [...event.fault.evidence] }));
    const samples = normalizeDataFlashRecords(records);
    for (const sample of samples) engine.processSample(sample);
    const result = [...faults.values()].sort((a, b) => a.startedAtMs - b.startedAtMs);
    const penalty = { info: 2, caution: 5, warning: 12, critical: 25 };
    const worstByDetector = /* @__PURE__ */ new Map();
    const severityRank = { info: 0, caution: 1, warning: 2, critical: 3 };
    for (const fault of result) {
      const previous = worstByDetector.get(fault.detectorId);
      if (!previous || severityRank[fault.severity] > severityRank[previous]) worstByDetector.set(fault.detectorId, fault.severity);
    }
    const healthScore = Math.max(0, 100 - [...worstByDetector.values()].reduce((sum, severity) => sum + penalty[severity], 0));
    const samplesWithTelemetry = samples.filter((sample) => Object.keys(sample.values).length > 0 || Object.keys(sample.textValues ?? {}).length > 0).length;
    const dataCoveragePct = Math.round(samplesWithTelemetry / samples.length * 100);
    const mlFindings = result.filter((fault) => fault.detectorId.includes("ml") || fault.detectorId.includes("anomaly")).length;
    return {
      faults: result,
      analyzedRecords: samples.length,
      startedAtMs: samples[0].timestampMs,
      endedAtMs: samples.at(-1).timestampMs,
      healthScore,
      dataCoveragePct,
      ruleFindings: result.length - mlFindings,
      mlFindings
    };
  }
  async function analyzeDataFlashRecordsWithProgress(records, onProgress) {
    if (!Array.isArray(records) || records.length === 0) throw new Error("The BIN file contains no timestamped DataFlash records.");
    let isSorted = true;
    for (let i = 0; i < records.length; i++) {
      const t = records[i]?.timestampMs;
      if (!Number.isFinite(t) || t < 0) throw new Error("The BIN file contains an invalid record timestamp.");
      if (isSorted && i > 0 && t < records[i - 1].timestampMs) isSorted = false;
    }
    onProgress?.(0.02);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const ordered = isSorted ? records : records.map((record, index) => ({ record, index })).sort((a, b) => a.record.timestampMs - b.record.timestampMs || a.index - b.index).map(({ record }) => record);
    onProgress?.(0.08);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const engine = new FaultDetectionEngine(createDefaultFaultDetectors());
    const faults = /* @__PURE__ */ new Map();
    const adapter = new DataFlashTelemetryAdapter();
    let samplesWithTelemetry = 0;
    const batchSize = Math.max(1e3, Math.min(25e3, Math.floor(ordered.length / 50)));
    let lastReported = -1;
    engine.onFaultEvent((event) => faults.set(event.fault.id, { ...event.fault, evidence: [...event.fault.evidence] }));
    for (let start = 0; start < ordered.length; start += batchSize) {
      const end = Math.min(ordered.length, start + batchSize);
      for (let index = start; index < end; index++) {
        const sample = adapter.normalize(ordered[index]);
        if (Object.keys(sample.values).length > 0 || Object.keys(sample.textValues ?? {}).length > 0) samplesWithTelemetry++;
        engine.processSample(sample);
      }
      const progress = 0.08 + end / ordered.length * 0.92;
      const roundedPercent = Math.floor(progress * 100);
      if (roundedPercent !== lastReported || end === ordered.length) {
        lastReported = roundedPercent;
        onProgress?.(progress);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const result = [...faults.values()].sort((a, b) => a.startedAtMs - b.startedAtMs);
    const penalty = { info: 2, caution: 5, warning: 12, critical: 25 };
    const worstByDetector = /* @__PURE__ */ new Map();
    const severityRank = { info: 0, caution: 1, warning: 2, critical: 3 };
    for (const fault of result) {
      const previous = worstByDetector.get(fault.detectorId);
      if (!previous || severityRank[fault.severity] > severityRank[previous]) worstByDetector.set(fault.detectorId, fault.severity);
    }
    const healthScore = Math.max(0, 100 - [...worstByDetector.values()].reduce((sum, severity) => sum + penalty[severity], 0));
    const mlFindings = result.filter((fault) => fault.detectorId.includes("ml") || fault.detectorId.includes("anomaly")).length;
    return {
      faults: result,
      analyzedRecords: ordered.length,
      startedAtMs: ordered[0].timestampMs,
      endedAtMs: ordered.at(-1).timestampMs,
      healthScore,
      dataCoveragePct: Math.round(samplesWithTelemetry / ordered.length * 100),
      ruleFindings: result.length - mlFindings,
      mlFindings
    };
  }
  if (typeof window !== "undefined") {
    window.AeroVaneAI = { analyzeDataFlashRecords, analyzeDataFlashRecordsWithProgress, normalizeDataFlashRecords, presentFaultNotification };
    window.AeroVaneAI = window.AeroVaneAI;
  }
})();
