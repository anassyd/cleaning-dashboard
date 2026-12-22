import { QR_PAYLOAD_PREFIX } from '@cpm/shared';
import { toDataURL } from 'qrcode';
import { useEffect, useState } from 'react';

export interface QrImage {
  payload: string;
  dataUrl: string | null;
  isError: boolean;
}

/** True for the printable payload the mobile scanner accepts (`cpm:v1:<token>`, D-20). */
export function isValidQrPayload(payload: string): boolean {
  return payload.startsWith(QR_PAYLOAD_PREFIX) && payload.length > QR_PAYLOAD_PREFIX.length;
}

/** Renders a payload to a PNG data URL. Error correction M and a quiet zone keep printed codes scannable. */
export async function renderQr(payload: string, width = 600): Promise<string> {
  if (!isValidQrPayload(payload)) throw new Error('Not a room QR payload');
  return toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width, color: { dark: '#0F172A', light: '#FFFFFF' } });
}

/** The QR image for a payload, re-rendered when the payload changes (after a regenerate). */
export function useQrImage(payload: string | null | undefined, width = 600): QrImage | null {
  const [image, setImage] = useState<QrImage | null>(null);
  useEffect(() => {
    if (!payload) return;
    let isActive = true;
    renderQr(payload, width)
      .then((dataUrl) => {
        if (isActive) setImage({ payload, dataUrl, isError: false });
      })
      .catch(() => {
        if (isActive) setImage({ payload, dataUrl: null, isError: true });
      });
    return () => {
      isActive = false;
    };
  }, [payload, width]);
  return image?.payload === payload ? image : null;
}
