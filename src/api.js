export class ApiError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...options,
      headers: options.body instanceof FormData
        ? options.headers
        : { "Content-Type": "application/json", ...options.headers },
    });
  } catch {
    throw new ApiError("SERVICE_UNAVAILABLE");
  }

  if (response.status === 204) return null;
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ApiError("INVALID_SERVER_RESPONSE", response.status);
  }
  if (!response.ok) throw new ApiError(payload.error?.code || "REQUEST_FAILED", response.status);
  return payload;
}

const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const authApi = {
  register: (body) => request("/api/auth/register", json("POST", body)),
  login: (body) => request("/api/auth/login", json("POST", body)),
  session: () => request("/api/auth/session"),
  me: () => request("/api/auth/me"),
  logout: () => request("/api/auth/logout", { method: "POST" }),
};

export const contributionApi = {
  list: () => request("/api/contributions/mine"),
  get: (id) => request(`/api/contributions/${encodeURIComponent(id)}`),
  create: (body) => request("/api/contributions", json("POST", body)),
  update: (id, body) => request(`/api/contributions/${encodeURIComponent(id)}`, json("PATCH", body)),
  remove: (id) => request(`/api/contributions/${encodeURIComponent(id)}`, { method: "DELETE" }),
  questions: (id, body) => request(`/api/contributions/${encodeURIComponent(id)}/interview/questions`, json("POST", body)),
  publish: (id, consent) => request(`/api/contributions/${encodeURIComponent(id)}/publish`, json("POST", { consent })),
  upload: (id, file, kind) => {
    const body = new FormData();
    body.append("file", file);
    body.append("kind", kind);
    return request(`/api/contributions/${encodeURIComponent(id)}/media`, { method: "POST", body });
  },
  removeMedia: (id, mediaId) => request(`/api/contributions/${encodeURIComponent(id)}/media/${encodeURIComponent(mediaId)}`, { method: "DELETE" }),
};

export const learningApi = {
  discover: (query = "", category = "") => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (category) params.set("category", category);
    return request(`/api/modules?${params.toString()}`);
  },
  saved: () => request("/api/learning/saved"),
  progress: () => request("/api/learning/progress"),
  bookmark: (id, saved) => request(`/api/modules/${encodeURIComponent(id)}/bookmark`, { method: saved ? "PUT" : "DELETE" }),
  markCompleted: (id, completed) => request(`/api/modules/${encodeURIComponent(id)}/progress`, json("PUT", { completed })),
};

export const storyApi = {
  list: () => request("/api/stories"),
  create: (body, image, audio) => {
    const data = new FormData();
    Object.entries(body).forEach(([key, value]) => data.append(key, value));
    if (image) data.append("image", image);
    if (audio) data.append("audio", audio);
    return request("/api/stories", { method: "POST", body: data });
  },
  update: (id, body) => request(`/api/stories/${encodeURIComponent(id)}`, json("PATCH", body)),
  remove: (id) => request(`/api/stories/${encodeURIComponent(id)}`, { method: "DELETE" }),
  like: (id, liked) => request(`/api/stories/${encodeURIComponent(id)}/like`, { method: liked ? "PUT" : "DELETE" }),
  comment: (id, body) => request(`/api/stories/${encodeURIComponent(id)}/comments`, json("POST", { body })),
};
