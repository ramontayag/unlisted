/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface NDEFRecordInit {
  recordType: string;
  mediaType?: string;
  id?: string;
  encoding?: string;
  lang?: string;
  data?: string | BufferSource | NDEFRecordInit[];
}

interface NDEFMessageInit {
  records: NDEFRecordInit[];
}

interface NDEFReaderInstance {
  write: (message: NDEFMessageInit | string, options?: { overwrite?: boolean; signal?: AbortSignal }) => Promise<void>;
  scan: (options?: { signal?: AbortSignal }) => Promise<void>;
}

interface NDEFReaderConstructor {
  new (): NDEFReaderInstance;
}

declare global {
  interface Window {
    NDEFReader?: NDEFReaderConstructor;
  }
}

export {};
