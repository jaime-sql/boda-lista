import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceProbeOptions, probeDeviceModel } from './device';

describe('probeDeviceModel', () => {
  afterEach(() => {
    delete window.LanguageModel;
  });

  it('builds the same createOptions the on-device session uses', () => {
    expect(deviceProbeOptions('es')).toEqual({
      expectedInputs: [{ type: 'text', languages: ['es'] }],
      expectedOutputs: [{ type: 'text', languages: ['es'] }],
    });
    expect(deviceProbeOptions('en')).toEqual({
      expectedInputs: [{ type: 'text', languages: ['es', 'en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    });
  });

  it('passes those options to availability', async () => {
    const options = deviceProbeOptions('en');
    const availability = vi.fn(async () => 'available');
    window.LanguageModel = { availability };
    await expect(probeDeviceModel(options)).resolves.toBe('available');
    expect(availability).toHaveBeenCalledTimes(1);
    expect(availability).toHaveBeenCalledWith(options);
  });

  it('returns unsupported when the Prompt API is missing', async () => {
    delete window.LanguageModel;
    await expect(probeDeviceModel(deviceProbeOptions('es'))).resolves.toBe('unsupported');
  });

  it('returns unavailable when availability throws', async () => {
    window.LanguageModel = {
      availability: async () => {
        throw new Error('boom');
      },
    };
    await expect(probeDeviceModel(deviceProbeOptions('es'))).resolves.toBe('unavailable');
  });
});
