import type { FaultDetector } from './detector';
import {
  AltitudeLossFaultDetector,
  AttitudeFaultDetector,
  BatteryFaultDetector,
  BasicSensorFaultDetector,
  CommunicationFaultDetector,
  EkfFaultDetector,
  GpsFaultDetector,
  MotorImbalanceFaultDetector,
  SensorStalenessFaultDetector,
  StatusTextFaultDetector,
  TemperatureFaultDetector,
  RealAnomalyDetector,
  VibrationFaultDetector,
} from './detectors';
import { FaultModelDetector } from './ml/fault-model-detector';
import { APPROVED_FAULT_MODELS } from './models/v2/approved';

/** Fresh detector instances for one independent live or saved-log session. */
export function createDefaultFaultDetectors(): FaultDetector[] {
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
    new RealAnomalyDetector(),
    // v2 per-family models; only fault classes that passed the release gate alert.
    new FaultModelDetector(APPROVED_FAULT_MODELS),
    new BasicSensorFaultDetector(),
  ];
}
