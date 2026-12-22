import { expect, type Page } from "@playwright/test";

export const PASSWORD = "password123";
export const REQUESTER_EMAIL = "requester@demo.com";
export const APPROVER_EMAIL = "approver@demo.com";
export const ADMIN_EMAIL = "admin@demo.com";

export const SEARCH_PLACEHOLDER =
  "Search title, description, department, project, or requester...";

const TOKEN_KEY = "hackathon_token";
const REFRESH_TOKEN_KEY = "hackathon_refresh_token";

const sessionCache = new Map<string, { token: string; refreshToken: string }>();

export function uniqueTitle(prefix: string): string {
  return `E2E ${prefix} ${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

export async function login(page: Page, email: string): Promise<void> {
  const cached = sessionCache.get(email);
  if (cached) {
    await page.goto("/login");
    await page.evaluate(
      ({ tokenKey, refreshTokenKey, token, refreshToken }) => {
        localStorage.setItem(tokenKey, token);
        localStorage.setItem(refreshTokenKey, refreshToken);
      },
      {
        tokenKey: TOKEN_KEY,
        refreshTokenKey: REFRESH_TOKEN_KEY,
        token: cached.token,
        refreshToken: cached.refreshToken,
      },
    );
    await page.goto("/");
    const restored = await page
      .getByRole("heading", { name: "Dashboard", exact: true })
      .waitFor({ state: "visible", timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    if (restored) {
      await expect(page).toHaveURL(/\/$/);
      return;
    }
    sessionCache.delete(email);
  }

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  const session = await page.evaluate(() => ({
    token: localStorage.getItem("hackathon_token"),
    refreshToken: localStorage.getItem("hackathon_refresh_token"),
  }));
  if (session.token && session.refreshToken) {
    sessionCache.set(email, { token: session.token, refreshToken: session.refreshToken });
  }
}

export async function logout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
}

export async function createRequest(
  page: Page,
  options: { title: string; amount: string; type?: string; description?: string },
): Promise<string> {
  await page.goto("/requests/new");
  await expect(page.getByRole("heading", { name: "New Request", exact: true })).toBeVisible();
  if (options.type && options.type !== "MATERIAL") {
    await page.getByLabel("Type", { exact: true }).selectOption(options.type);
  }
  await page.getByLabel("Title", { exact: true }).fill(options.title);
  await page
    .getByLabel("Description", { exact: true })
    .fill(options.description ?? `Automated test request: ${options.title}`);
  await page.getByLabel("Amount", { exact: true }).fill(options.amount);
  await page.getByRole("button", { name: "Submit for approval", exact: true }).click();

  const duplicateLink = page.getByRole("link", { name: "View submitted request" });
  await Promise.race([
    page.waitForURL(/\/requests\/[^/]+$/),
    duplicateLink
      .waitFor({ state: "visible", timeout: 15_000 })
      .then(() => duplicateLink.click()),
  ]);
  await expect(page.getByRole("heading", { level: 1, name: options.title })).toBeVisible();
  return new URL(page.url()).pathname.replace("/requests/", "");
}