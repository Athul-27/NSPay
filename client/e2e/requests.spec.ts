import { expect, test } from "@playwright/test";
import { REQUESTER_EMAIL, SEARCH_PLACEHOLDER, createRequest, login, uniqueTitle } from "./helpers";

test.describe("requests", () => {
  test("submitting a request lands on its detail page with pending status", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    const title = uniqueTitle("laptop");
    const id = await createRequest(page, { title, amount: "5000" });

    await expect(page).toHaveURL(new RegExp(`/requests/${id}$`));
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Request details" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
    await expect(page.getByText("PENDING", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Awaiting approval", { exact: true })).toBeVisible();
  });

  test("request appears in the list, search, and saved views", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    const title = uniqueTitle("monitor");
    await createRequest(page, { title, amount: "6500" });

    await page.goto("/requests");
    await expect(page.getByRole("heading", { name: "Requests", exact: true })).toBeVisible();

    const search = page.getByPlaceholder(SEARCH_PLACEHOLDER);
    await search.fill(title);
    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row).toBeVisible();
    await expect(row.getByText("PENDING", { exact: true })).toBeVisible();
    await expect(row.getByText("MATERIAL", { exact: true })).toBeVisible();

    const views = page.getByRole("group", { name: "Saved views" });
    await views.getByRole("button", { name: "Pending", exact: true }).click();
    await expect(row).toBeVisible();

    await views.getByRole("button", { name: "Approved", exact: true }).click();
    await expect(row).toHaveCount(0);

    await views.getByRole("button", { name: "My requests", exact: true }).click();
    await expect(row).toBeVisible();
  });

  test("required fields are validated before submit", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    await page.goto("/requests/new");
    await page.getByRole("button", { name: "Submit for approval", exact: true }).click();
    await expect(page.getByText("Title, description and amount are required.")).toBeVisible();
  });

  test("draft can be saved and shows with draft status", async ({ page }) => {
    await login(page, REQUESTER_EMAIL);
    const title = uniqueTitle("draft");
    await page.goto("/requests/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page
      .getByLabel("Description", { exact: true })
      .fill("Draft created by the e2e suite.");
    await page.getByLabel("Amount", { exact: true }).fill("1234");
    await page.getByRole("button", { name: "Save as draft", exact: true }).click();

    await expect(page).toHaveURL(/\/requests$/);
    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill(title);
    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row).toBeVisible();
    await expect(row.getByText("DRAFT", { exact: true })).toBeVisible();
  });
});