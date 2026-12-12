import { requireAccess } from "./entitlements.js";

/** The browser's print dialog provides Save as PDF without transmitting the response. */
export function printResponse(title, text) {
  requireAccess("exportPdf");
  const popup = window.open("", "_blank");
  if (!popup) throw new Error("Allow pop-ups to open the PDF print dialog.");
  popup.opener = null;
  const doc = popup.document;
  doc.title = title || "Proposal response";
  const heading = doc.createElement("h1");
  heading.textContent = doc.title;
  const body = doc.createElement("div");
  body.style.whiteSpace = "pre-wrap";
  body.textContent = text;
  doc.body.append(heading, body);
  popup.addEventListener("afterprint", () => popup.close(), { once: true });
  popup.focus();
  popup.print();
}
