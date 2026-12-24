import { AudioSensor, BinarySensor, HumiditySensor, MotionSensor, ScryptedDeviceBase, ScryptedInterface, TemperatureUnit, Thermometer } from "@scrypted/sdk";
import { UnifiProtect } from "./main";
import { UnifiMotionDevice, debounceMotionDetected } from "./camera-sensors";
import { ProtectSensorConfig } from "./unifi-protect";

/**
 * Protect reports every sensor model with the same record, whether or not the hardware
 * has a given probe: a USL-Motion has a temperature and humidity stat that is always null,
 * which HomeKit shows as 0°C. Only expose what Protect says is enabled on the device.
 * A capability is dropped only when Protect explicitly reports it as off, so records that
 * lack a setting keep the interface, as before.
 */
export function getSensorInterfaces(sensor: Readonly<ProtectSensorConfig>): ScryptedInterface[] {
    const isEnabled = (settings: { isEnabled?: boolean } | undefined) => settings?.isEnabled !== false;
    // featureFlags lists the probes the hardware has. waterLeak is listed on both the
    // UP-Sense and the USL-Environmental; older records may not include featureFlags at all.
    const featureFlags = (sensor as any).featureFlags;

    const interfaces: ScryptedInterface[] = [];
    // todo light sensor
    if (isEnabled(sensor.temperatureSettings))
        interfaces.push(ScryptedInterface.Thermometer);
    if (isEnabled(sensor.humiditySettings))
        interfaces.push(ScryptedInterface.HumiditySensor);
    if (isEnabled(sensor.alarmSettings))
        interfaces.push(ScryptedInterface.AudioSensor);
    // the contact sensor only reports when the sensor is mounted on a door, window or garage.
    if (sensor.mountType !== 'none' && sensor.mountType !== 'leak')
        interfaces.push(ScryptedInterface.BinarySensor);
    if (isEnabled(sensor.motionSettings))
        interfaces.push(ScryptedInterface.MotionSensor);
    if (!featureFlags || featureFlags.waterLeak)
        interfaces.push(ScryptedInterface.FloodSensor);
    return interfaces;
}

export class UnifiSensor extends ScryptedDeviceBase implements Thermometer, HumiditySensor, AudioSensor, BinarySensor, MotionSensor, UnifiMotionDevice {
    motionTimeout: NodeJS.Timeout;

    constructor(public protect: UnifiProtect, nativeId: string, protectSensor: Readonly<ProtectSensorConfig>) {
        super(nativeId);
        this.temperatureUnit = TemperatureUnit.C;
        this.updateState(protectSensor);
        this.console.log(protectSensor);
    }

    findSensor() {
        const id = this.protect.findId(this.nativeId);
        return this.protect.api.bootstrap.sensors.find(sensor => sensor.id === id);
    }

    async setTemperatureUnit(temperatureUnit: TemperatureUnit): Promise<void> {
        // no op. not supported since it is headless.
    }

    updateState(sensor?: Readonly<ProtectSensorConfig>) {
        sensor = sensor || this.findSensor();
        if (!sensor)
            return;
        this.temperature = sensor.stats.temperature.value;
        this.humidity = sensor.stats.humidity.value;
        // todo light sensor
        this.binaryState = sensor.isOpened;
        this.audioDetected = !!sensor.alarmTriggeredAt;
        // sensors with an external leak probe report it separately from the internal probe.
        // externalLeakDetectedAt is not in the unifi-protect typings yet.
        const externalLeakDetectedAt = (sensor as any).externalLeakDetectedAt;
        this.flooded = !!sensor.leakDetectedAt || !!externalLeakDetectedAt;
        if (!!sensor.isMotionDetected)
            debounceMotionDetected(this);
    }

    setMotionDetected(motionDetected: boolean) {
        this.motionDetected = motionDetected;
    }
}
