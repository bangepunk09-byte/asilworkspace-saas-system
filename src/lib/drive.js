import { clearDriveAuth, getDriveAccessToken, googleDriveOAuthSignIn } from "./auth";

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";

/**
 * Extracts a Google Drive folder ID from a URL or raw ID string,
 * and returns both the folderId and a clean direct Google Drive folder URL.
 */
export function parseDriveFolderInput(input = "") {
  const trimmed = String(input || "").trim();
  if (!trimmed) {
    const defaultUrl = "https://drive.google.com/drive/my-drive";
    return {
      folderId: "",
      url: defaultUrl,
      driveUrl: defaultUrl
    };
  }

  // Match /folders/FOLDER_ID
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch && folderMatch[1]) {
    const id = folderMatch[1];
    const url = `https://drive.google.com/drive/folders/${id}`;
    return {
      folderId: id,
      url,
      driveUrl: url
    };
  }

  // Match ?id=FOLDER_ID
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch && idParamMatch[1]) {
    const id = idParamMatch[1];
    const url = `https://drive.google.com/drive/folders/${id}`;
    return {
      folderId: id,
      url,
      driveUrl: url
    };
  }

  // If it's already a full http/https URL (e.g. drive.google.com or docs.google.com)
  if (/^https?:\/\//i.test(trimmed)) {
    return {
      folderId: "",
      url: trimmed,
      driveUrl: trimmed
    };
  }

  // Otherwise treat raw string as folder ID
  const url = `https://drive.google.com/drive/folders/${trimmed}`;
  return {
    folderId: trimmed,
    url,
    driveUrl: url
  };
}

export function getStoredDriveToken() {
  return null;
}

/**
 * Ensures we have an active Google Drive OAuth access token in memory, triggering popup if needed.
 */
export async function ensureDriveToken(interactive = true) {
  let token = await getDriveAccessToken();
  if (!token && interactive) {
    const res = await googleDriveOAuthSignIn();
    token = res?.accessToken || null;
  }
  return token;
}

/**
 * Lists folders from the user's connected Google Drive.
 */
export async function listGoogleDriveFolders(tokenOrQuery = "", maybeQuery = "") {
  let token = tokenOrQuery;
  let searchQuery = maybeQuery;
  if (!token || token.length < 25) {
    searchQuery = tokenOrQuery;
    token = await ensureDriveToken(false);
  }
  if (!token) throw new Error("Silakan hubungkan akun Google Drive terlebih dahulu");

  let q = "mimeType = 'application/vnd.google-apps.folder' and trashed = false";
  if (searchQuery && searchQuery.trim()) {
    const safeQ = searchQuery.trim().replace(/'/g, "\\'");
    q += ` and name contains '${safeQ}'`;
  }

  const params = new URLSearchParams({
    q,
    pageSize: "30",
    fields: "files(id, name, description, webViewLink, iconLink, modifiedTime, shared, owners(displayName, emailAddress))",
    orderBy: "modifiedTime desc"
  });

  const response = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (response.status === 401 || response.status === 403) {
    clearDriveAuth();
    throw new Error("Sesi Google Drive kedaluwarsa atau belum diizinkan.");
  }

  if (!response.ok) {
    throw new Error("Gagal memuat daftar folder dari Google Drive");
  }

  const data = await response.json();
  return Array.isArray(data.files) ? data.files : [];
}

/**
 * Lists files inside a specific Google Drive folder.
 */
export async function listGoogleDriveFilesInFolder(folderId, explicitToken = null) {
  const token = explicitToken || (await ensureDriveToken(false));
  if (!token) throw new Error("Silakan hubungkan akun Google Drive terlebih dahulu");

  const safeFolder = String(folderId || "root").replace(/'/g, "\\'");
  const q = `'${safeFolder}' in parents and trashed = false`;
  const params = new URLSearchParams({
    q,
    pageSize: "50",
    fields: "files(id, name, mimeType, size, webViewLink, iconLink, modifiedTime, owners(displayName, emailAddress))",
    orderBy: "folder,modifiedTime desc",
  });

  const response = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (response.status === 401 || response.status === 403) {
    clearDriveAuth();
    throw new Error("Sesi Google Drive kedaluwarsa atau belum diizinkan.");
  }

  if (!response.ok) {
    throw new Error("Gagal memuat file dari folder Google Drive");
  }

  const data = await response.json();
  return Array.isArray(data.files) ? data.files : [];
}

/**
 * Uploads a File/Blob directly to Google Drive (optionally inside a parent folder).
 */
export async function uploadFileToGoogleDrive(file, folderId = "", explicitToken = null) {
  const token = explicitToken || (await ensureDriveToken(true));
  if (!token) throw new Error("Silakan hubungkan akun Google Drive terlebih dahulu");

  const metadata = {
    name: file.name || "Untitled",
    description: "Diunggah melalui CIRCLESPACE",
    ...(folderId ? { parents: [folderId] } : {}),
  };

  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("file", file);

  const response = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,modifiedTime",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }
  );

  if (response.status === 401 || response.status === 403) {
    clearDriveAuth();
    throw new Error("Sesi Google Drive kedaluwarsa.");
  }

  if (!response.ok) {
    throw new Error("Gagal mengunggah file ke Google Drive");
  }

  return response.json();
}

/**
 * Creates a new folder directly in the user's Google Drive and returns its metadata + webViewLink.
 */
export async function createGoogleDriveFolder(tokenOrName, maybeName = "", description = "") {
  let token = tokenOrName;
  let name = maybeName;
  if (!maybeName) {
    name = tokenOrName;
    token = await ensureDriveToken(true);
  }
  if (!token) throw new Error("Silakan hubungkan akun Google terlebih dahulu");

  const response = await fetch(
    `${DRIVE_API_BASE}/files?fields=id,name,description,webViewLink,modifiedTime`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name: String(name || "New Folder").trim(),
        description: description.trim() || "Folder dibuat melalui CIRCLESPACE",
        mimeType: "application/vnd.google-apps.folder"
      })
    }
  );

  if (!response.ok) {
    throw new Error("Gagal membuat folder di Google Drive");
  }

  const folder = await response.json();
  return {
    ...folder,
    webViewLink: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`
  };
}
