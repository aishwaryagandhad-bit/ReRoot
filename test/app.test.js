import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApplication } from "../server/app.js";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+bsv8AAAAASUVORK5CYII=",
  "base64",
);

async function startFixture(directory) {
  const app = createApplication({
    databasePath: join(directory, "test.sqlite"),
    uploadDir: join(directory, "uploads"),
    serveStatic: false,
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    app,
    server,
    origin,
    close: async () => {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
      app.locals.close();
    },
  };
}

function client(origin, jar = { cookie: "" }) {
  return {
    jar,
    async request(path, options = {}) {
      const headers = new Headers(options.headers || {});
      if (jar.cookie) headers.set("Cookie", jar.cookie);
      const response = await fetch(`${origin}${path}`, { ...options, headers });
      const setCookies = response.headers.getSetCookie?.() || [];
      const sessionCookie = setCookies.find((value) => value.startsWith("reroot.sid="));
      if (sessionCookie) jar.cookie = sessionCookie.split(";")[0];
      return response;
    },
    async json(path, options = {}) {
      const response = await this.request(path, options);
      return { response, body: response.status === 204 ? null : await response.json() };
    },
  };
}

const register = (name, role) => ({
  name,
  identifier: { type: "email", value: `${role}-${randomUUID()}@example.test` },
  password: `Rr-${randomUUID()}-safe`,
  consent: true,
  role,
});

function jsonOptions(method, body) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

test("auth validates input, rejects duplicates, persists sessions, and logs out", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "reroot-auth-"));
  let fixture = await startFixture(directory);
  t.after(async () => {
    if (fixture?.server.listening) await fixture.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let contributor = client(fixture.origin);

  assert.equal((await contributor.request("/api/auth/me")).status, 401);
  const anonymousSession = await contributor.json("/api/auth/session");
  assert.equal(anonymousSession.response.status, 200);
  assert.equal(anonymousSession.body.user, null);
  const invalid = await contributor.json("/api/auth/register", jsonOptions("POST", {
    ...register("A", "contributor"),
    identifier: { type: "email", value: "not-an-email" },
  }));
  assert.equal(invalid.response.status, 400);

  const registration = register("Contributor Example", "contributor");
  const created = await contributor.json("/api/auth/register", jsonOptions("POST", registration));
  assert.equal(created.response.status, 201);
  assert.equal(created.body.user.role, "contributor");
  assert.ok(contributor.jar.cookie);

  const duplicate = await contributor.request("/api/auth/register", jsonOptions("POST", registration));
  assert.equal(duplicate.status, 409);

  const account = fixture.app.locals.database.prepare("SELECT password_hash FROM users WHERE id = ?").get(created.body.user.id);
  assert.notEqual(account.password_hash, registration.password);
  assert.match(account.password_hash, /^\$2[aby]\$/);

  await fixture.close();
  fixture = await startFixture(directory);
  contributor = client(fixture.origin, contributor.jar);
  const persisted = await contributor.json("/api/auth/me");
  assert.equal(persisted.response.status, 200);
  assert.equal(persisted.body.user.id, created.body.user.id);

  const invalidLogin = await client(fixture.origin).request("/api/auth/login", jsonOptions("POST", {
    identifier: registration.identifier,
    password: "wrong-password",
  }));
  assert.equal(invalidLogin.status, 401);

  assert.equal((await contributor.request("/api/auth/logout", { method: "POST" })).status, 204);
  assert.equal((await contributor.request("/api/auth/me")).status, 401);

  const loggedIn = client(fixture.origin);
  const login = await loggedIn.json("/api/auth/login", jsonOptions("POST", {
    identifier: registration.identifier,
    password: registration.password,
  }));
  assert.equal(login.response.status, 200);
  assert.equal(login.body.user.role, "contributor");
});

test("contributor can publish a real module for learners and receive credited Stories", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "reroot-journey-"));
  const fixture = await startFixture(directory);
  t.after(async () => {
    await fixture.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const contributor = client(fixture.origin);
  const contributorDetails = register("Knowledge Keeper", "contributor");
  const createdUser = await contributor.json("/api/auth/register", jsonOptions("POST", contributorDetails));
  assert.equal(createdUser.response.status, 201);

  const draftResponse = await contributor.json("/api/contributions", jsonOptions("POST", {
    title: "Hand-shaped clay bowl",
    description: "A locally documented pottery practice.",
    category: "pottery",
    language: "en",
    transcript: "I learned this practice from my family.",
  }));
  assert.equal(draftResponse.response.status, 201);
  const draft = draftResponse.body.contribution;

  const suggestions = await contributor.json(`/api/contributions/${draft.id}/interview/questions`, jsonOptions("POST", {
    language: "en",
  }));
  assert.equal(suggestions.body.source, "rule-based");
  assert.ok(suggestions.body.questions.some((item) => item.field === "materials"));
  assert.ok(suggestions.body.questions.some((item) => item.field === "safety"));

  const upload = new FormData();
  upload.append("kind", "image");
  upload.append("file", new Blob([png], { type: "image/png" }), "process.png");
  const image = await contributor.json(`/api/contributions/${draft.id}/media`, { method: "POST", body: upload });
  assert.equal(image.response.status, 201);
  assert.equal(image.body.media.kind, "image");

  const save = await contributor.json(`/api/contributions/${draft.id}`, jsonOptions("PATCH", {
    materials: "Clay",
    tools: "Hands and a wooden rib",
    preparation: "Knead the clay until workable.",
    steps: "Shape the base, raise the walls, smooth the rim.",
    tips: "Work slowly and keep the clay damp.",
    mistakes: "",
    safety: "Keep the work area clear.",
    regionalVariations: "Nearby families use different rim shapes.",
  }));
  assert.equal(save.response.status, 200);
  const remainingQuestions = await contributor.json(`/api/contributions/${draft.id}/interview/questions`, jsonOptions("POST", {
    language: "en",
  }));
  assert.deepEqual(remainingQuestions.body.questions.map((item) => item.field), ["mistakes"]);
  const deniedPublish = await contributor.request(`/api/contributions/${draft.id}/publish`, jsonOptions("POST", { consent: false }));
  assert.equal(deniedPublish.status, 400);

  const published = await contributor.json(`/api/contributions/${draft.id}/publish`, jsonOptions("POST", { consent: true }));
  assert.equal(published.response.status, 201);
  assert.equal(published.body.module.completeness, 88);
  assert.deepEqual(published.body.module.missingFields, ["mistakes"]);

  const learner = client(fixture.origin);
  const learnerDetails = register("Curious Learner", "learner");
  const learnerRegistration = await learner.json("/api/auth/register", jsonOptions("POST", learnerDetails));
  assert.equal(learnerRegistration.response.status, 201);
  assert.equal(learnerRegistration.body.user.role, "learner");
  assert.equal((await learner.request("/api/auth/logout", { method: "POST" })).status, 204);
  const learnerLogin = await learner.json("/api/auth/login", jsonOptions("POST", {
    identifier: learnerDetails.identifier,
    password: learnerDetails.password,
  }));
  assert.equal(learnerLogin.response.status, 200);
  assert.equal(learnerLogin.body.user.role, "learner");

  const discovery = await learner.json("/api/modules?q=clay&category=pottery");
  assert.equal(discovery.response.status, 200);
  assert.equal(discovery.body.modules.length, 1);
  const module = discovery.body.modules[0];
  assert.equal(module.contributor.name, "Knowledge Keeper");
  assert.equal(module.media[0].kind, "image");

  assert.equal((await learner.request(`/api/modules/${module.id}/bookmark`, { method: "PUT" })).status, 204);
  assert.equal((await learner.request(`/api/modules/${module.id}/progress`, jsonOptions("PUT", { completed: true }))).status, 200);
  assert.equal((await learner.json("/api/learning/saved")).body.modules.length, 1);
  assert.equal((await learner.json("/api/learning/progress")).body.modules[0].completed, true);

  const storyForm = new FormData();
  storyForm.set("moduleId", module.id);
  storyForm.set("text", "I tried this at home and learned to shape the rim carefully.");
  storyForm.set("learned", "How to shape a clay rim.");
  storyForm.set("difficulties", "Keeping the wall even.");
  storyForm.set("consent", "true");
  storyForm.append("image", new Blob([png], { type: "image/png" }), "creation.png");
  const story = await learner.json("/api/stories", { method: "POST", body: storyForm });
  assert.equal(story.response.status, 201);
  assert.equal(story.body.story.module.contributor, "Knowledge Keeper");

  assert.equal((await learner.request(`/api/stories/${story.body.story.id}/like`, { method: "PUT" })).status, 204);
  assert.equal((await learner.request(`/api/stories/${story.body.story.id}/comments`, jsonOptions("POST", { body: "Thank you for sharing." }))).status, 201);
  const contributorStories = await contributor.json("/api/stories");
  assert.equal(contributorStories.body.stories.length, 1);
  assert.equal(contributorStories.body.stories[0].author.name, "Curious Learner");
  assert.equal((await contributor.request(`/api/stories/${story.body.story.id}`, { method: "DELETE" })).status, 403);
});

test("role protection and media validation reject unauthorized or unsupported requests", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "reroot-permissions-"));
  const fixture = await startFixture(directory);
  t.after(async () => {
    await fixture.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const learner = client(fixture.origin);
  assert.equal((await learner.request("/api/modules")).status, 401);
  const account = register("Learner Example", "learner");
  assert.equal((await learner.request("/api/auth/register", jsonOptions("POST", account))).status, 201);
  assert.equal((await learner.request("/api/contributions", jsonOptions("POST", {
    title: "Not allowed", category: "pottery", language: "en",
  }))).status, 403);

  const contributor = client(fixture.origin);
  assert.equal((await contributor.request("/api/auth/register", jsonOptions("POST", register("Contributor Owner", "contributor")))).status, 201);
  const draft = await contributor.json("/api/contributions", jsonOptions("POST", {
    title: "Private draft", category: "weaving", language: "kn",
  }));
  const badUpload = new FormData();
  badUpload.append("kind", "image");
  badUpload.append("file", new Blob(["not an image"], { type: "image/png" }), "invalid.png");
  const rejected = await contributor.request(`/api/contributions/${draft.body.contribution.id}/media`, { method: "POST", body: badUpload });
  assert.equal(rejected.status, 400);
});
