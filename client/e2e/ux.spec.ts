import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, REQUESTER_EMAIL, login } from "./helpers";

test.describe("ux", () => {
  test("dark mode toggle applies, persists across reload, and reverts", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    const html = page.locator("html");

    await expect(html).not.toHaveClass(/dark/);
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(html).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("pf-theme"))).toBe("dark");

    await page.reload();
    await expect(html).toHaveClass(/dark/);
    await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();

    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(html).not.toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("pf-theme"))).toBe("light");
  });

  test("notification bell opens the dropdown and View all navigates to the page", async ({
    page,
  }) => {
    await login(page, REQUESTER_EMAIL);
    await page.getByRole("button", { name: "Notifications", exact: true }).click();
    await expect(page.getByRole("link", { name: "View all" })).toBeVisible();

    await page.getByRole("link", { name: "View all" }).click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  });

  test("requester nav hides admin-only links and direct access is denied", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    await expect(page.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Approvals", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Requests", exact: true }).first()).toBeVisible();

    await page.goto("/admin");
    await expect(page.getByText("Access denied")).toBeVisible();
  });

  test("admin sees admin nav and can open the admin page", async ({ page }) => {
    await login(page, ADMIN_EMAIL);
    const adminLink = page.getByRole("link", { name: "Admin", exact: true });
    await expect(adminLink).toBeVisible();
    await adminLink.click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { level: 1, name: "Admin", exact: true })).toBeVisible();
  });

  test("sidebar navigation moves between pages", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    await page.getByRole("link", { name: "Requests", exact: true }).first().click();
    await expect(page).toHaveURL(/\/requests$/);
    await expect(page.getByRole("heading", { name: "Requests", exact: true })).toBeVisible();

    await page.getByRole("link", { name: "New Request", exact: true }).first().click();
    await expect(page).toHaveURL(/\/requests\/new$/);
    await expect(page.getByRole("heading", { name: "New Request", exact: true })).toBeVisible();
  });
});