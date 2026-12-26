import { useEffect, useState } from 'react';
import {
  isWebNfcSupported,
  isWebShareSupported,
  NTAG213_CAPACITY_BYTES,
  utf8ByteLength,
  writeUrlToNfc,
} from '../sharing/nfc';
import { renderQrSvg } from '../sharing/qr';
import { Drawer } from './Drawer';

export interface ShareDrawerProps {
  open: boolean;
  title: string;
  shareUrl: string;
  onClose: () => void;
}

export function ShareDrawer({ open, title, shareUrl, onClose }: ShareDrawerProps) {
  const [qrSvg, setQrSvg] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [nfcState, setNfcState] = useState<'idle' | 'writing' | 'written' | 'error'>('idle');
  const [nfcError, setNfcError] = useState<string | null>(null);

  const webNfcSupported = isWebNfcSupported();
  const webShareSupported = isWebShareSupported();
  const byteLength = utf8ByteLength(shareUrl);

  useEffect(() => {
    if (!open || !shareUrl) return;
    let active = true;
    void renderQrSvg(shareUrl)
      .then((svg) => {
        if (active) setQrSvg(svg);
      })
      .catch(() => {
        if (active) setQrSvg('');
      });
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setNfcState('idle');
      setNfcError(null);
    }
  }, [open]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted clipboard contexts
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleNativeShare = async () => {
    if (!webShareSupported || !shareUrl) return;
    try {
      await navigator.share({
        title: title || 'Unlisted',
        text: `Join "${title || 'Unlisted'}"`,
        url: shareUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleWriteNfc = async () => {
    if (!shareUrl) return;
    setNfcState('writing');
    setNfcError(null);
    try {
      await writeUrlToNfc(shareUrl);
      setNfcState('written');
    } catch (error) {
      setNfcState('error');
      setNfcError(
        error instanceof Error ? error.message : 'Could not write to NFC sticker.',
      );
    }
  };

  return (
    <Drawer open={open} title="Share" onClose={onClose}>
      <div className="panel-section">
        <div
          className="qr-frame"
          aria-label="Offline QR code for this list"
          dangerouslySetInnerHTML={qrSvg ? { __html: qrSvg } : undefined}
        />
        <p className="helper-text helper-text--center">
          Anyone with this link can view and edit this list.
        </p>
      </div>

      <div className="panel-section">
        <span className="section-label">Private list link</span>
        <div className="share-url-box" data-graphical-private>{shareUrl}</div>
        <button type="button" className="btn-primary" onClick={() => void handleCopy()}>
          {copied ? 'Copied' : 'Copy Link'}
        </button>

        {webShareSupported && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void handleNativeShare()}
          >
            Share link
          </button>
        )}
      </div>

      {webNfcSupported && (
        <div className="panel-section">
          {byteLength > NTAG213_CAPACITY_BYTES - 16 && (
            <div className="nfc-meter">
              <span className="section-label">Tag capacity</span>
              <span>
                {byteLength} / {NTAG213_CAPACITY_BYTES} B
              </span>
            </div>
          )}
          <button
            type="button"
            className="btn-secondary"
            disabled={nfcState === 'writing'}
            onClick={() => void handleWriteNfc()}
          >
            {nfcState === 'writing' ? 'Hold tag near phone…' : 'Write to NFC sticker'}
          </button>
          {nfcState === 'written' && (
            <p className="success-text">Sticker written. Tap any unlocked phone to open.</p>
          )}
          {nfcState === 'error' && nfcError && <p className="error-text">{nfcError}</p>}
          <p className="helper-text">
            Tap an unlocked phone to the sticker to open this list.
          </p>
        </div>
      )}
    </Drawer>
  );
}
