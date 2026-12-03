import { useI18n } from "../../i18n.jsx";
import React from "react";

const MapArtwork = React.memo(function MapArtwork() {
  const { t, message, locale } = useI18n();
  return (
    <svg
      className="map-art"
      viewBox="0 0 680 440"
      aria-hidden="true"
      translate="no"
    >
      <defs>
        <pattern id="grid" width="42" height="42" patternUnits="userSpaceOnUse">
          <path
            d="M42 0H0V42"
            fill="none"
            stroke="var(--muted)"
            strokeOpacity=".085"
          />
        </pattern>
        <radialGradient id="glow">
          <stop stopColor="var(--gold)" stopOpacity=".17" />
          <stop offset="1" stopColor="var(--bg)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="land" x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="var(--muted)" stopOpacity=".28" />
          <stop offset="1" stopColor="var(--line)" stopOpacity=".1" />
        </linearGradient>
      </defs>
      <rect width="680" height="440" fill="url(#grid)" />
      <ellipse cx="400" cy="230" rx="300" ry="230" fill="url(#glow)" />
      <g
        fill="url(#land)"
        stroke="var(--muted)"
        strokeWidth="1"
        strokeOpacity=".35"
        transform="rotate(-12 380 220)"
      >
        <path d="M290 49l20 11 1 27-21 16-6 24-29 7-12 27-26 8-13 34 15 23 18-1 4-28 24-8 14 21-9 27 17 21 34 7 22 25-5 37 27 34 17 6 12-25-22-28-1-19 30 8 26 28 24 5 5-18-23-25 8-17 33 2 21 22 25-2 12-18 25 8 18-14-10-25 20-13 28 12 32-5 20-31-9-28-32-8-11-20 16-32-8-28-30-15-31 12-18-18-28-1-16 20-24 1-13-24 16-17-9-19-24-5-14 21-6 39-17 11-9-16 5-29-17-12-17 5z" />
        <path d="M215 170l-18-19-6-26-15-8-13 15 9 23-7 25 13 22 22-6zM161 155l-18-9-9 21 5 19 17-7zM259 279l-36 4-27 14-11 30 17 19 19 1 24-27 22-9zM305 352l46 6 35-9 32 13 49-5 37 23 24 35-25 29H285l-31-31 14-33z" />
        <g fill="none" strokeDasharray="3 4" strokeOpacity=".3">
          <path d="M281 197l39 28 31-11 19-28 39 10 10 45 38 21M247 248l48-10 20 46m36-70 17 53 40 13M408 196l41-29 52 19 52-3" />
        </g>
      </g>
      <g fill="none" stroke="var(--gold)">
        <circle cx="391" cy="221" r="106" strokeOpacity=".15" />
        <circle
          cx="391"
          cy="221"
          r="77"
          strokeOpacity=".25"
          strokeDasharray="2 8"
        />
        <circle cx="391" cy="221" r="36" strokeOpacity=".3" />
        <path d="M268 221h28m190 0h28M391 98v28m0 190v28" strokeOpacity=".4" />
        <path
          d="M242 280l149-59 136-57"
          strokeDasharray="5 7"
          strokeOpacity=".6"
        />
      </g>
      <g fill="var(--gold)">
        <circle cx="391" cy="221" r="5" />
        <circle cx="242" cy="280" r="3" />
        <circle cx="527" cy="164" r="3" />
      </g>
      <g transform="translate(589 63)" stroke="var(--muted)" opacity=".6">
        <path d="M0 0v33M-7 15L0 0l7 15" fill="none" />
        <text x="-3" y="-9" fill="var(--muted)" stroke="none" fontSize="9">
          N
        </text>
      </g>
    </svg>
  );
});

export default MapArtwork;
