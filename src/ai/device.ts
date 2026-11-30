export type DeviceAvailability =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable'
  | 'unsupported';

/** Same shape `onDeviceLanguageConfig` passes to the Firebase AI on-device session. */
export interface DeviceCreateOptions {
  expectedInputs: { type: 'text'; languages: string[] }[];
  expectedOutputs: { type: 'text'; languages: string[] }[];
}

/** Prompt API options for the UI or question language. English also accepts Spanish input. */
export function deviceProbeOptions(lang: 'es' | 'en'): DeviceCreateOptions {
  return {
    expectedInputs: [{ type: 'text', languages: lang === 'en' ? ['es', 'en'] : ['es'] }],
    expectedOutputs: [{ type: 'text', languages: [lang] }],
  };
}

export async function probeDeviceModel(createOptions: DeviceCreateOptions): Promise<DeviceAvailability> {
  const languageModel = window.LanguageModel;
  if (!languageModel || typeof languageModel.availability !== 'function') {
    return 'unsupported';
  }
  try {
    const status = await languageModel.availability(createOptions);
    if (
      status === 'available' ||
      status === 'downloadable' ||
      status === 'downloading' ||
      status === 'unavailable'
    ) {
      return status;
    }
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}
