import React from "react";

export default function Modal({ title, subtitle, onClose, children, footer }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        {title && <h2>{title}</h2>}
        {subtitle && <p className="sub">{subtitle}</p>}
        {children}
        {footer && <div style={{ marginTop: "1.25rem" }}>{footer}</div>}
      </div>
    </div>
  );
}
