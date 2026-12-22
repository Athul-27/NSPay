import { expect, test } from "@playwright/test";
import {
  APPROVER_EMAIL,
  REQUESTER_EMAIL,
  SEARCH_PLACEHOLDER,
  createRequest,
  login,
  logout,
  uniqueTitle,
} from "./helpers";

test.describe("approvals", () => {
  test("approver approves a pending request and the requester sees it approved", async ({
    page,
  }) => {
    await login(page, REQUESTER_EMAIL);
    const title = uniqueTitle("approval-flow");
    const id = await createRequest(page, { title, amount: "5000" });

    await logout(page);
    await login(page, APPROVER_EMAIL);
    await page.goto("/approvals");
    await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toBeVisible();

    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill(title);
    await expect(page.getByRole("link", { name: title })).toBeVisible();
    await expect(page.getByText("Your decision is step 1 of 1")).toBeVisible();

    await page.getByRole("button", { name: "Approve", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Approve request" })).toBeVisible();
    await expect(dialog.getByText(`Approve "${title}"?`)).toBeVisible();
    await dialog.getByRole("button", { name: "Confirm approval", exact: true }).click();

    await expect(page.getByText(`Approved "${title}"`)).toBeVisible();
    await expect(page.getByRole("link", { name: title })).toHaveCount(0);

    await logout(page);
    await login(page, REQUESTER_EMAIL);
    await page.goto(`/requests/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByText("APPROVED", { exact: true }).first()).toBeVisible();
  });

  test("approver can reject a request with a comment", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    const title = uniqueTitle("rejection-flow");
    const id = await createRequest(page, { title, amount: "4200" });

    await logout(page);
    await login(page, APPROVER_EMAIL);
    await page.goto("/approvals");
    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill(title);

    await page.getByRole("button", { name: "Reject", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Reject request" })).toBeVisible();
    await dialog.getByLabel("Comment (optional)").fill("Budget not available this quarter.");
    await dialog.getByRole("button", { name: "Confirm rejection", exact: true }).click();

    await expect(page.getByText(`Rejected "${title}"`)).toBeVisible();

    await logout(page);
    await login(page, REQUESTER_EMAIL);
    await page.goto(`/requests/${id}`);
    await expect(page.getByText("REJECTED", { exact: true }).first()).toBeVisible();
    await expect(
      page.getByRole("listitem").filter({ hasText: "Step 1" }).first(),
    ).toContainText("Budget not available this quarter.");
  });

  test("requester cannot open the approvals page", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    await page.goto("/approvals");
    await expect(page.getByText("Access denied")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toHaveCount(0);
  });
});