import { ImageResponse } from 'next/og';

export const size = {
  width: 512,
  height: 512,
};

export const contentType = 'image/png';

/**
 * Spec B3 & A12: logo mark at 56% of a black rounded square (radius 22%).
 */
export default function Icon() {
  const markPx = Math.round(512 * 0.56);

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
          borderRadius: '22%',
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
