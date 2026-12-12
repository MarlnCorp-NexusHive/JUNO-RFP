/**
 * Prominent payment-method badges for checkout / Plan & billing.
 * Nominative fair use: identify selectable processors only.
 */
import React from "react";

const shell = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "100%",
  minHeight: 58,
  padding: "0 12px",
  borderRadius: 10,
  flexShrink: 0,
  boxSizing: "border-box",
  overflow: "hidden",
  boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
};

const wordBase = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  maxWidth: "100%",
  whiteSpace: "nowrap",
  fontFamily: "Helvetica Neue, Arial, Helvetica, sans-serif",
  lineHeight: 1,
  userSelect: "none",
};

function Word({ children, color = "#fff", size = "clamp(15px, 2.4vw, 22px)", tracking = "0.5px", weight = 700, italic = false }) {
  return (
    <span
      style={{
        ...wordBase,
        color,
        fontSize: size,
        fontWeight: weight,
        letterSpacing: tracking,
        fontStyle: italic ? "italic" : "normal",
      }}
    >
      {children}
    </span>
  );
}

export default function PaymentMethodMark({ id, title }) {
  const label = title || id;
  switch (id) {
    case "paypal":
      return (
        <span
          style={{ ...shell, background: "linear-gradient(120deg, #003087 35%, #009CDE 100%)" }}
          aria-hidden
          title={label}
        >
          <Word size="clamp(16px, 2.6vw, 22px)" tracking="0.2px" weight={800}>
            <span style={{ color: "#fff" }}>Pay</span>
            <span style={{ color: "#9FD4F5" }}>Pal</span>
          </Word>
        </span>
      );
    case "stripe":
      return (
        <span style={{ ...shell, background: "#635BFF" }} aria-hidden title={label}>
          <Word size="clamp(16px, 2.6vw, 22px)" tracking="-0.6px" weight={700}>
            stripe
          </Word>
        </span>
      );
    case "apple_pay":
      return (
        <span style={{ ...shell, background: "#000" }} aria-hidden title={label}>
          <Word size="clamp(15px, 2.4vw, 20px)" tracking="0.4px" weight={500}>
            <svg width="18" height="22" viewBox="0 0 18 22" fill="none" aria-hidden style={{ flexShrink: 0 }}>
              <path
                d="M14.7 11.6c0-2.5 2-3.7 2.1-3.8-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-2-.9-3.3-.8-1.7 0-3.3 1-4.1 2.5-1.8 3.1-.5 7.6 1.3 10.1.8 1.2 1.9 2.6 3.2 2.5 1.3-.1 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.3-1.2 3.1-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.5-1-2.5-3.8zM12.3 4.2c.7-.9 1.2-2.1 1-3.3-1 .1-2.2.7-2.9 1.5-.6.8-1.2 2-1 3.2 1.1.1 2.2-.5 2.9-1.4z"
                fill="#fff"
              />
            </svg>
            Pay
          </Word>
        </span>
      );
    case "square":
      return (
        <span style={{ ...shell, background: "#000" }} aria-hidden title={label}>
          <Word size="clamp(14px, 2.2vw, 18px)" tracking="0.3px" weight={600}>
            <svg width="24" height="24" viewBox="0 0 26 26" fill="none" aria-hidden style={{ flexShrink: 0 }}>
              <rect x="1" y="1" width="24" height="24" rx="5" fill="#fff" />
              <rect x="7.5" y="7.5" width="11" height="11" rx="2.2" fill="#000" />
            </svg>
            Square
          </Word>
        </span>
      );
    case "stax":
      return (
        <span
          style={{ ...shell, background: "linear-gradient(120deg, #3D1558 0%, #7B2D8E 100%)" }}
          aria-hidden
          title={label}
        >
          <Word size="clamp(15px, 2.4vw, 20px)" tracking="3px" weight={800}>
            STAX
          </Word>
        </span>
      );
    case "visa":
      return (
        <span style={{ ...shell, background: "#1A1F71" }} aria-hidden title={label}>
          <Word size="clamp(18px, 2.8vw, 24px)" tracking="3.5px" weight={800} italic color="#F7A800">
            VISA
          </Word>
        </span>
      );
    default:
      return (
        <span style={{ ...shell, background: "#3D4F66" }} aria-hidden title={label}>
          <Word size={16}>Pay</Word>
        </span>
      );
  }
}
