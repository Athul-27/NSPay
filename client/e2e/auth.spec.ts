import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, PASSWORD, login } from "./helpers";

test.describe("authentication", () => {
  test("login page shows branding and demo accounts", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "NSPay", exact: true })).toBeVisible();
    await expect(page.getByText("Every dollar, accounted for.")).toBeVisible();
    await expect(page.getByText("Demo accounts (password: password123)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Requester", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approver", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Admin", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toBeVisible();
  });

  test("valid credentials land on the dashboard as the right user", async ({ page }) => {
    await login(page, ADMIN_EMAIL);
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    await expect(page.getByText("Ada Admin")).toBeVisible();
    await expect(page.getByText(/ADMIN · IT/)).toBeVisible();
  });

  test("invalid password shows an error and stays on login", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(ADMIN_EMAIL);
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Invalid email or password")).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
  });

  test("demo account button prefills credentials", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Requester", exact: true }).click();
    await expect(page.getByLabel("Email")).toHaveValue("requester@demo.com");
    await expect(page.getByLabel("Password")).toHaveValue(PASSWORD);
  });

  test("logout clears the session and protected routes redirect back", async ({ page }) => {
    await login(page, ADMIN_EMAIL);
    await page.getByRole("button", { name: "Log out", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();

    await page.goto("/requests");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel("Email")).toBeVisible();
  });

  test("unauthenticated visit to a protected route redirects to login", async ({ page }) => {
    await page.goto("/requests");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: "NSPay", exact: true })).toBeVisible();
  });
});