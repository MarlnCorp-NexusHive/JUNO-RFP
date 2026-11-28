import API from "../../../services/api";

export const MAX_VERSIONS_PER_DOC = 5;

export const DOC_CATEGORIES = [
  "Proposal",
  "Budget",
  "Compliance",
  "RFP / Amendment",
  "Subaward",
  "Other",
];

export async function listProjectDocuments(projectId) {
  const { data } = await API.get("/trial/documents", {
    params: projectId ? { projectId } : undefined,
  });
  return Array.isArray(data?.documents) ? data.documents : [];
}

export async function createDocumentWithFile({ projectId, name, category, note, file }) {
  const form = new FormData();
  form.append("file", file);
  if (projectId) form.append("projectId", projectId);
  if (name) form.append("name", name);
  if (category) form.append("category", category);
  if (note) form.append("note", note);
  const { data } = await API.post("/trial/documents", form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
}

export async function uploadNewDocumentVersion({ docId, file, note, force = false }) {
  const form = new FormData();
  form.append("file", file);
  if (note) form.append("note", note);
  if (force) form.append("force", "true");
  const { data } = await API.post(`/trial/documents/${encodeURIComponent(docId)}/versions`, form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
}

export async function restoreDocumentVersion({ docId, versionId, note }) {
  const { data } = await API.post(
    `/trial/documents/${encodeURIComponent(docId)}/versions/${encodeURIComponent(versionId)}/restore`,
    note ? { note } : {},
  );
  return data;
}

export async function downloadDocumentVersion({ docId, versionId, fileName }) {
  const res = await API.get(
    `/trial/documents/${encodeURIComponent(docId)}/versions/${encodeURIComponent(versionId)}/download`,
    { responseType: "blob" },
  );
  const blobUrl = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = fileName || "document";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
}

export async function deleteDocumentVersion({ docId, versionId }) {
  const { data } = await API.delete(
    `/trial/documents/${encodeURIComponent(docId)}/versions/${encodeURIComponent(versionId)}`,
  );
  return data;
}

export async function deleteDocument(docId) {
  const { data } = await API.delete(`/trial/documents/${encodeURIComponent(docId)}`);
  return data;
}

export async function hashFileSha256(file) {
  try {
    const buf = await file.arrayBuffer();
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const digest = await crypto.subtle.digest("SHA-256", buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch {
    // fallback below
  }
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/** Sample documents with multi-version history for the proposal_manager demo login. */
export function buildDemoDocumentsForProject(projectId, projectName = "Grant Project") {
  const slug = String(projectName || "project")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28) || "project";

  const now = Date.now();
  const hoursAgo = (h) => new Date(now - h * 3600 * 1000).toISOString();

  return [
    {
      id: `demo-doc-${projectId}-narrative`,
      projectId,
      name: "Technical Proposal Narrative",
      category: "Proposal",
      nextVersion: 6,
      createdAt: hoursAgo(240),
      updatedAt: hoursAgo(3),
      versions: [
        {
          id: `demo-ver-${projectId}-n5`,
          version: 5,
          fileName: `${slug}-technical-narrative-v5.docx`,
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: 482_310,
          sha256: "demo-hash-n5",
          note: "Final red-team edits and executive summary tightened to 1 page",
          uploadedBy: { name: "Sarah Chen", email: "sarah@demo.org" },
          uploadedAt: hoursAgo(3),
          restoredFrom: null,
          demoContent: `Technical Proposal Narrative (v5)\nProject: ${projectName}\n\nFinal red-team edits and executive summary tightened to 1 page.`,
        },
        {
          id: `demo-ver-${projectId}-n4`,
          version: 4,
          fileName: `${slug}-technical-narrative-v4.docx`,
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: 476_900,
          sha256: "demo-hash-n4",
          note: "Added evaluation rubric citations and Year 2 milestones",
          uploadedBy: { name: "Marcus Vance", email: "marcus@demo.org" },
          uploadedAt: hoursAgo(28),
          restoredFrom: null,
          demoContent: `Technical Proposal Narrative (v4)\nProject: ${projectName}\n\nAdded evaluation rubric citations and Year 2 milestones.`,
        },
        {
          id: `demo-ver-${projectId}-n3`,
          version: 3,
          fileName: `${slug}-technical-narrative-v3.docx`,
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: 451_120,
          sha256: "demo-hash-n3",
          note: "Incorporated clinical partner feedback on Section 3",
          uploadedBy: { name: "Priya Nair", email: "priya@demo.org" },
          uploadedAt: hoursAgo(74),
          restoredFrom: null,
          demoContent: `Technical Proposal Narrative (v3)\nProject: ${projectName}\n\nIncorporated clinical partner feedback on Section 3.`,
        },
        {
          id: `demo-ver-${projectId}-n2`,
          version: 2,
          fileName: `${slug}-technical-narrative-v2.docx`,
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: 398_440,
          sha256: "demo-hash-n2",
          note: "Pink-team draft with staffing plan",
          uploadedBy: { name: "Sarah Chen", email: "sarah@demo.org" },
          uploadedAt: hoursAgo(148),
          restoredFrom: null,
          demoContent: `Technical Proposal Narrative (v2)\nProject: ${projectName}\n\nPink-team draft with staffing plan.`,
        },
        {
          id: `demo-ver-${projectId}-n1`,
          version: 1,
          fileName: `${slug}-technical-narrative-v1.docx`,
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: 312_080,
          sha256: "demo-hash-n1",
          note: "Initial outline and compliance matrix",
          uploadedBy: { name: "Sarah Chen", email: "sarah@demo.org" },
          uploadedAt: hoursAgo(240),
          restoredFrom: null,
          demoContent: `Technical Proposal Narrative (v1)\nProject: ${projectName}\n\nInitial outline and compliance matrix.`,
        },
      ],
    },
    {
      id: `demo-doc-${projectId}-budget`,
      projectId,
      name: "Budget Workbook & Justification",
      category: "Budget",
      nextVersion: 4,
      createdAt: hoursAgo(160),
      updatedAt: hoursAgo(14),
      versions: [
        {
          id: `demo-ver-${projectId}-b3`,
          version: 3,
          fileName: `${slug}-budget-workbook-v3.xlsx`,
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          size: 164_800,
          sha256: "demo-hash-b3",
          note: "Updated indirect cost rate to 15% de minimis",
          uploadedBy: { name: "David Kim", email: "david@demo.org" },
          uploadedAt: hoursAgo(14),
          restoredFrom: null,
          demoContent: `Budget Workbook (v3)\nProject: ${projectName}\n\nUpdated indirect cost rate to 15% de minimis.`,
        },
        {
          id: `demo-ver-${projectId}-b2`,
          version: 2,
          fileName: `${slug}-budget-workbook-v2.xlsx`,
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          size: 159_210,
          sha256: "demo-hash-b2",
          note: "Added subaward travel and equipment quotes",
          uploadedBy: { name: "David Kim", email: "david@demo.org" },
          uploadedAt: hoursAgo(62),
          restoredFrom: null,
          demoContent: `Budget Workbook (v2)\nProject: ${projectName}\n\nAdded subaward travel and equipment quotes.`,
        },
        {
          id: `demo-ver-${projectId}-b1`,
          version: 1,
          fileName: `${slug}-budget-workbook-v1.xlsx`,
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          size: 141_500,
          sha256: "demo-hash-b1",
          note: "Initial upload",
          uploadedBy: { name: "Sarah Chen", email: "sarah@demo.org" },
          uploadedAt: hoursAgo(160),
          restoredFrom: null,
          demoContent: `Budget Workbook (v1)\nProject: ${projectName}\n\nInitial budget draft.`,
        },
      ],
    },
    {
      id: `demo-doc-${projectId}-rfp`,
      projectId,
      name: "Solicitation & Amendment Package",
      category: "RFP / Amendment",
      nextVersion: 3,
      createdAt: hoursAgo(300),
      updatedAt: hoursAgo(48),
      versions: [
        {
          id: `demo-ver-${projectId}-r2`,
          version: 2,
          fileName: `${slug}-rfp-amendment-01.pdf`,
          mimeType: "application/pdf",
          size: 1_284_500,
          sha256: "demo-hash-r2",
          note: "Amendment 01 — Q&A addendum and extended deadline",
          uploadedBy: { name: "Priya Nair", email: "priya@demo.org" },
          uploadedAt: hoursAgo(48),
          restoredFrom: null,
          demoContent: `Solicitation Amendment 01 (v2)\nProject: ${projectName}`,
        },
        {
          id: `demo-ver-${projectId}-r1`,
          version: 1,
          fileName: `${slug}-rfp-original.pdf`,
          mimeType: "application/pdf",
          size: 1_190_200,
          sha256: "demo-hash-r1",
          note: "Original NOFO / RFP release",
          uploadedBy: { name: "Priya Nair", email: "priya@demo.org" },
          uploadedAt: hoursAgo(300),
          restoredFrom: null,
          demoContent: `Original Solicitation (v1)\nProject: ${projectName}`,
        },
      ],
    },
  ];
}
