import React from "react";

export default function LifeStatus({ status }) {
  const label =
    status === "Living" || status === "Deceased" ? status : "Unknown";
  return (
    <span className={"life-status status-" + label.toLowerCase()}>
      {label === "Unknown" ? "Status unknown" : label}
    </span>
  );
}
