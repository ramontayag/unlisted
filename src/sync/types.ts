export type SyncOrigin = 'webrtc' | 'nostr';

export type RelayConnectionState = 'connecting' | 'connected' | 'unreachable';

export interface RelayStatus {
  url: string;
  state: RelayConnectionState;
  lastError?: string;
}

export interface NostrSnapshotMeta {
  eventId: string;
  deviceId?: string;
}

export interface PhotoBlobPayload {
  photoId: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface WebRtcTransport {
  broadcast(update: Uint8Array, targetPeerId?: string): void;
  onUpdate(handler: (update: Uint8Array) => void): () => void;
  onPeerJoin(handler: (peerId: string) => void): () => void;
  onPeerCountChange(handler: (count: number) => void): () => void;
  getPeerCount(): number;
  requestPhotos?(photoIds: string[], targetPeerId?: string): void;
  onPhotoRequest?(handler: (photoIds: string[], peerId: string) => void): () => void;
  sendPhotoBlob?(payload: PhotoBlobPayload, targetPeerId?: string): void;
  onPhotoBlob?(handler: (payload: PhotoBlobPayload, peerId: string) => void): () => void;
  destroy(): void;
}

export interface NostrTransport {
  publishSnapshot(stateUpdate: Uint8Array): Promise<void>;
  onSnapshot(handler: (update: Uint8Array, meta: NostrSnapshotMeta) => void): () => void;
  onRelayReady?(handler: () => void): () => void;
  onStatusChange(handler: (statuses: RelayStatus[]) => void): () => void;
  getStatuses(): RelayStatus[];
  setRelayUrls?(urls: string[]): void;
  destroy(): void;
}
