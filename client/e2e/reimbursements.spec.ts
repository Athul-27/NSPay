import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, REQUESTER_EMAIL, login } from "./helpers";

test.describe("reimbursements", () => {
  test("admin can open the reimbursements page", async ({ page }) => {
    await login(page, ADMIN_EMAIL);
    await page.goto("/reimbursements");
    await expect(
      page.getByRole("heading", { level: 1, name: "Reimbursements", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Submit reimbursement" })).toBeVisible();
    await expect(page.getByText("Access denied")).toHaveCount(0);
  });

  test("requester can open the reimbursements page", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    await page.getByRole("link", { name: "Reimbursements", exact: true }).first().click();
    await expect(page).toHaveURL(/\/reimbursements$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Reimbursements", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Submit reimbursement" })).toBeVisible();
  });
});