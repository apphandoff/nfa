import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};

export const contentType = 'image/png';

export default function AppleIcon() {
  const markPx = Math.round(180 * 0.56);

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#000000',
        }}
      >
        <svg
          width={markPx}
          height={markPx}
          viewBox="0 0 48 48"
          fill="none"
          stroke="#F5F5F5"
          strokeWidth="5"
          strokeLinecap="butt"
        >
          <path d="M12 40V22a12 12 0 0 1 24 0v3" />
          <path d="M36 33v7" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
