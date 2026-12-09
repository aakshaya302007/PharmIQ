import { test, expect } from '../frontend/node_modules/@playwright/test/index.mjs';
import AxeBuilder from '../frontend/node_modules/@axe-core/playwright/dist/index.mjs';

test.describe('PharmIQ End-to-End, Data Entry, Guided Demo & Accessibility Suite', () => {
  test('full 9-page workflow, Add Medicine persistence, Guided Demo, INR check & axe-core WCAG', async ({
    page,
    context,
  }) => {
    test.setTimeout(180000);
    await page.goto('/');

    // 1. Overview loads with INR KPIs + Guided Demo button
    await expect(page.getByRole('heading', { name: /Supply Network Overview/i })).toBeVisible({
      timeout: 45000,
    });
    await expect(page.getByText('Facilities Monitored')).toBeVisible();
    await expect(page.getByText(/₹/).first()).toBeVisible();

    const overviewText = await page.locator('main').innerText();
    expect(overviewText).not.toMatch(/\$[0-9]|USD/);

    // axe-core WCAG 2.2 AA check on Overview
    const axeOverview = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      axeOverview.violations.filter((v) => ['critical', 'serious'].includes(v.impact))
    ).toEqual([]);

    // 1b. Judge-Friendly Guided Demo walkthrough (Steps 1 -> 7)
    await page.getByRole('button', { name: /Guided Demo/i }).click();
    await expect(page.getByText(/Step 1: Predicted Shortage Detected/i)).toBeVisible({
      timeout: 10000,
    });
    for (let s = 0; s < 5; s++) {
      await page.getByRole('button', { name: /Next Step/i }).click();
    }
    await expect(page.getByText(/Step 6: Human Approval/i)).toBeVisible();
    await page.getByRole('button', { name: /Approve & Simulate Transfer/i }).click();
    await expect(page.getByText(/Step 7: Verified Before-and-After Impact/i)).toBeVisible({
      timeout: 10000,
    });
    await page.getByRole('button', { name: /Finish Walkthrough/i }).click();

    // 2. Medicine Inventory: Add Medicine -> verify persistence on reload -> expand batch
    await page.getByRole('link', { name: 'Medicine Inventory' }).click();
    await expect(page.getByRole('heading', { name: 'Medicine Inventory' })).toBeVisible();
    await page.getByRole('button', { name: /^Add Medicine$/i }).click();
    await page.getByLabel(/Medicine Name/i).fill('Meropenem');
    await page.getByLabel(/Strength/i).fill('500 mg');
    await page.getByRole('textbox', { name: /Formulation/i }).fill('Vial');
    await page.getByLabel(/Measurement Unit/i).fill('vials');
    await page.getByLabel(/Batch Number/i).fill('MERO-26A');
    await page.getByLabel(/Initial Quantity/i).fill('120');
    await page.getByLabel(/Unit Cost/i).fill('380');
    await page.getByLabel(/Minimum Safety Stock/i).fill('25');
    await page.getByLabel(/Initial Daily Demand/i).fill('12');
    await page.getByRole('button', { name: /Save Medicine & Stock/i }).click();
    await expect(page.getByText(/Added Meropenem/i)).toBeVisible({ timeout: 10000 });

    // Persist after reload
    await page.reload();
    await expect(page.getByRole('button', { name: /Toggle batch details/i }).first()).toBeVisible({
      timeout: 15000,
    });
    await page.getByLabel(/Search medicines/i).fill('Meropenem');
    await expect(page.getByRole('cell', { name: /^Meropenem/i })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Reset', exact: true }).click();

    const firstExpand = page.getByRole('button', { name: /Toggle batch details/i }).first();
    await expect(firstExpand).toContainText(/View Details/i);
    await firstExpand.click();
    const invDialog = page.getByRole('dialog');
    await expect(invDialog).toBeVisible();
    await expect(invDialog.getByText(/Batch Breakdown/i)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const axeInv = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axeInv.violations.filter((v) => ['critical', 'serious'].includes(v.impact))).toEqual([]);

    // 3. Stockout Predictions + collapsible chart + centered prediction detail modal
    await page.getByRole('link', { name: 'Stockout Predictions' }).click();
    await expect(page.getByRole('heading', { name: 'Stockout Predictions' })).toBeVisible();
    await expect(page.getByRole('button', { name: /View prediction/i }).first()).toBeVisible({
      timeout: 10000,
    });
    const chartToggleBtn = page.getByRole('button', { name: /Collapse Chart/i });
    await expect(chartToggleBtn).toHaveAttribute('aria-expanded', 'true');
    await chartToggleBtn.click();
    await expect(page.getByRole('button', { name: /Show Chart/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    await page.getByRole('button', { name: /Show Chart/i }).click();
    await page.getByRole('button', { name: /View prediction/i }).first().click();
    const stockDialog = page.getByRole('dialog');
    await expect(stockDialog).toBeVisible();
    await expect(stockDialog.getByText(/Recommended Action/i)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: '30-Day' }).click();
    await expect(page.getByText('Critical Risk')).toBeVisible();

    // 4. Expiry Intelligence (INR + Review Batch centered modal + Diazepam whole-unit Explore Redistribution)
    await page.getByRole('link', { name: 'Expiry Intelligence' }).click();
    await expect(page.getByRole('heading', { name: 'Expiry Intelligence' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0, { timeout: 15000 });
    await page.getByRole('button', { name: /Review batch/i }).first().click();
    const expDialog = page.getByRole('dialog');
    await expect(expDialog).toBeVisible();
    await expect(expDialog.getByText(/FEFO Consumption Math/i)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const expText = await page.locator('main').innerText();
    expect(expText).toContain('₹');
    expect(expText).not.toMatch(/\$[0-9]|USD/);
    expect(expText).not.toContain('Redistribute up to 14.67');

    // Locate Diazepam, verify whole-number ampoules, click Explore Redistribution -> centered modal + compliance attestation
    await page.getByLabel('Search expiring batches').fill('Diazepam');
    await expect(page.getByText(/Redistribute up to \d+ ampoules/i).first()).toBeVisible();
    await page.getByRole('link', { name: 'Explore Redistribution' }).first().click();
    await expect(page.getByRole('heading', { name: 'Smart Redistribution' })).toBeVisible({ timeout: 10000 });
    const diazModal = page.getByRole('dialog');
    await expect(diazModal).toBeVisible({ timeout: 8000 });
    await expect(diazModal.getByText(/Diazepam/i).first()).toBeVisible();
    await expect(diazModal.getByText(/Controlled substance/i).first()).toBeVisible();

    // Verify controlled-medicine approval requires compliance checkbox before confirming
    await diazModal.getByRole('button', { name: /Approve & Reserve/i }).click();
    const diazConfirm = page.getByRole('dialog').last();
    const diazApproveBtn = diazConfirm.getByRole('button', { name: /Approve & Reserve/i });
    await expect(diazApproveBtn).toBeDisabled();
    await diazConfirm.getByRole('checkbox').check();
    await expect(diazApproveBtn).toBeEnabled();
    await diazApproveBtn.click();
    await expect(diazModal.getByText(/Transfer approved and donor batch reserved/i)).toBeVisible({
      timeout: 10000,
    });
    // Close modal and verify batch allocation metrics reflect reserved qty without contradicting
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(/Batch Redistribution Assessment/i)).toBeVisible();
    await expect(page.getByText(/Reserved \(Approved\)/i)).toBeVisible();
    await page.getByRole('button', { name: /View All Proposals|Clear Filters/i }).first().click();

    // 5. Smart Redistribution: summary cards, dedicated Actions column, Review Transfer -> centered modal workflow
    await page.getByRole('link', { name: 'Smart Redistribution' }).click();
    await expect(page.getByRole('heading', { name: 'Smart Redistribution' })).toBeVisible();
    const redistTable = page.locator('table').first();
    await expect(redistTable).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByText(/Review a proposed transfer to inspect safety checks/i)
    ).toBeVisible();
    await expect(page.getByText('Pending Approvals')).toBeVisible();
    await expect(page.getByText('Approved Transfers')).toBeVisible();
    await expect(page.getByText('Completed Transfers')).toBeVisible();

    const boxBefore = await redistTable.boundingBox();
    const firstRow = redistTable
      .locator('tbody tr', { has: page.getByRole('button', { name: 'Review Transfer' }) })
      .filter({ hasNotText: /Diazepam|Morphine/i })
      .first();
    await expect(firstRow).toContainText('relieved');
    expect(await firstRow.innerText()).not.toMatch(/-\d+/);

    // Click explicit "Review Transfer" button -> centered modal opens without shifting table
    await firstRow.getByRole('button', { name: 'Review Transfer' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible({ timeout: 5000 });
    await expect(drawer.getByText(/Why This Transfer Is Recommended/i)).toBeVisible();
    await expect(drawer.getByText(/Donor Safe Capacity/i)).toBeVisible();
    await expect(drawer.getByText(/What happens next/i)).toBeVisible();
    // Test expandable modal sections
    await drawer.getByRole('button', { name: /Transportation & Batch Details/i }).click();
    await expect(drawer.getByText(/whole pkg/i)).toBeVisible();
    const modalBox = await drawer.boundingBox();
    const vpSize = page.viewportSize();
    expect(modalBox.width).toBeLessThanOrEqual(950);
    expect(modalBox.height).toBeLessThanOrEqual(vpSize.height * 0.86);
    expect(Math.abs(modalBox.x + modalBox.width / 2 - vpSize.width / 2)).toBeLessThanOrEqual(24);
    expect(Math.abs(modalBox.y + modalBox.height / 2 - vpSize.height / 2)).toBeLessThanOrEqual(24);
    const boxAfter = await redistTable.boundingBox();
    expect(Math.round(boxAfter.width)).toBe(Math.round(boxBefore.width));
    expect(Math.round(boxAfter.x)).toBe(Math.round(boxBefore.x));

    await drawer.getByRole('button', { name: /Approve & Reserve/i }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: /Approve & Reserve/i }).click();
    await expect(drawer.getByText(/Transfer approved and donor batch reserved/i)).toBeVisible({
      timeout: 10000,
    });

    await drawer.getByRole('button', { name: /Simulate Dispatch/i }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: /Simulate Dispatch/i }).click();
    await expect(drawer.getByText(/Shipment dispatched and now In Transit/i)).toBeVisible({
      timeout: 10000,
    });

    await drawer.getByRole('button', { name: /Confirm Delivery/i }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: /Confirm Delivery/i }).click();
    await expect(drawer.getByText(/Delivery confirmed!/i)).toBeVisible({
      timeout: 10000,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // 6. Procurement Planning (Tabs, Dynamic PO Tracking Summary Cards & Review Procurement modal)
    await page.getByRole('link', { name: 'Procurement Planning' }).click();
    await expect(page.getByRole('heading', { name: 'Procurement Planning' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByRole('tab', { name: /Procurement Recommendations/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByText('Total Incoming Orders')).toBeVisible();
    await expect(page.getByText('Confirmed Orders')).toBeVisible();
    await expect(page.getByRole('button', { name: /Delayed Orders/i })).toBeVisible();

    await page.getByRole('button', { name: /Review procurement/i }).first().click();
    const procDialog = page.getByRole('dialog');
    await expect(procDialog).toBeVisible();
    await expect(procDialog.getByText(/Full Rationale/i)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Click Delayed Orders summary card to jump to Purchase Order Tracking with delayed orders filtered
    await page.getByRole('button', { name: /Delayed Orders/i }).click();
    await expect(page.getByRole('tab', { name: /Purchase Order Tracking/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(
      page.getByRole('heading', { name: /Tracked Incoming & Simulated Purchase Orders/i })
    ).toBeVisible();
    await page.getByRole('tab', { name: /Procurement Recommendations/i }).click();
    await expect(page.getByRole('tab', { name: /Procurement Recommendations/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    // 7. AI Assistant: Welcome cards, ChatGPT/Gemini conversation stream, history rename/delete, regenerate, follow-up & deep-link
    const expectLiveGemini = process.env.EXPECT_LIVE_GEMINI === '1';
    await page.getByRole('link', { name: 'AI Assistant' }).click();
    await expect(page.getByRole('heading', { name: /AI Decision Intelligence Assistant/i })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /How can I help you manage your medicine supply today\?/i })
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /Identify critical medicine shortages/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Find safe redistribution opportunities/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Analyze medicines approaching expiry/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Optimize procurement requirements/i })).toBeVisible();

    await page.getByLabel(/Ask a supply-chain question/i).fill('What is the stock status of Meropenem?');
    await page.getByRole('button', { name: /^Ask$/i }).click();
    await expect(page.locator('article').first()).toContainText(/Meropenem/i, { timeout: 45000 });
    await expect(page.locator('article').first()).toContainText(/120/);
    if (expectLiveGemini) {
      await expect(page.locator('article').first()).toContainText('Gemini-powered intelligence');
    }
    await expect(page.getByRole('button', { name: 'Suggestions' })).toBeVisible();
    await page.locator('article').first().getByRole('button', { name: /Details, Calculations & Sources/i }).click();
    await expect(page.locator('article').first().getByText(/Sources:/i)).toBeVisible();

    await page.getByLabel(/Ask a supply-chain question/i).fill('Which medicine is most critical?');
    await page.getByRole('button', { name: /^Ask$/i }).click();
    await expect(page.locator('article').nth(1)).toContainText(/Critical|Oxytocin/i, { timeout: 45000 });
    if (expectLiveGemini) {
      await expect(page.locator('article').nth(1)).toContainText('Gemini-powered intelligence');
    }

    await page.getByLabel(/Ask a supply-chain question/i).fill('Can another hospital provide it?');
    await page.getByRole('button', { name: /^Ask$/i }).click();
    await expect(page.getByText(/Before vs\. After Transfer Impact/i).first()).toBeVisible({ timeout: 45000 });
    if (expectLiveGemini) {
      await expect(page.locator('article').nth(2)).toContainText('Gemini-powered intelligence');
    }

    // Verify conversation history rename, reload/navigation persistence & clean new conversation transition
    await page.getByRole('button', { name: /Rename conversation/i }).first().click();
    await page.getByLabel('Conversation title').fill('Meropenem Audit');
    await page.getByRole('button', { name: 'Save conversation name' }).click();
    await expect(page.getByText('Meropenem Audit')).toBeVisible();

    // Navigate away and back + hard reload to verify DB-backed AI history persists cleanly
    await page.getByRole('link', { name: 'Overview' }).click();
    await expect(page.getByRole('heading', { name: /Supply Network Overview/i })).toBeVisible();
    await page.getByRole('link', { name: 'AI Assistant' }).click();
    await expect(page.getByText('Meropenem Audit')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('What is the stock status of Meropenem?')).toBeVisible({ timeout: 10000 });
    await page.reload();
    await expect(page.getByText('Meropenem Audit')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('What is the stock status of Meropenem?')).toBeVisible({ timeout: 10000 });

    await page.getByRole('button', { name: 'New Conversation' }).click();
    await expect(
      page.getByRole('heading', { name: /How can I help you manage your medicine supply today\?/i })
    ).toBeVisible();
    await page.getByRole('button', { name: /Delete conversation Meropenem Audit/i }).click();
    await expect(page.getByText('Meropenem Audit')).toHaveCount(0);

    // 8. Reports & Analytics (Tabs, Explainable Charts, Facility Numerator/Denominator, How-Calculated Toggle)
    await page.getByRole('link', { name: 'Reports & Analytics' }).click();
    await expect(page.getByRole('heading', { name: /Reports & Analytics/i })).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0, { timeout: 15000 });
    await page.getByRole('button', { name: /How is this calculated\?/i }).first().click();
    await expect(page.getByText(/Overlapping proposals/i)).toBeVisible();
    await page.getByRole('tab', { name: /Facility Health & Risk Drivers/i }).click();
    await expect(page.getByText(/Facility Health Breakdown/i)).toBeVisible();
    await page.getByRole('tab', { name: /Demand & Consumption Trends/i }).click();
    await expect(page.getByText(/Aggregate Network Unit Index Trend/i)).toBeVisible();

    // 9. Scenario Simulator (auto-scroll + focus transfer to impact section) + Reset
    await page.getByRole('link', { name: 'Scenario Simulator' }).click();
    await expect(page.getByRole('heading', { name: 'Scenario Simulator' })).toBeVisible();
    await page.getByRole('button', { name: /Emergency Demand Surge/i }).click();
    await page.getByRole('button', { name: 'Run Simulation' }).click();
    await expect(page.getByText(/Before vs\. After Simulation Impact/i)).toBeVisible({
      timeout: 25000,
    });
    const focusedImpactId = await page.evaluate(() => document.activeElement?.id || '');
    expect(focusedImpactId).toBe('simulation-impact');

    // Session Isolation check in separate browser context
    const secondPage = await context.browser().newPage();
    await secondPage.goto('/');
    await expect(secondPage.getByText('Simulated Network').first()).toBeVisible({ timeout: 15000 });
    await secondPage.close();

    // Reset Demo
    await page.getByRole('button', { name: 'Reset Demo' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Reset Workspace' }).click();
    await expect(page.getByText('Simulated Network').first()).toBeVisible({ timeout: 10000 });
  });

  test('axe-core WCAG 2.1 AA accessibility audit across all 9 pages', async ({ page }) => {
    test.setTimeout(240000);
    const routes = [
      { path: '/', heading: /Supply Network Overview/i },
      { path: '/inventory', heading: /^Medicine Inventory$/i },
      { path: '/stockouts', heading: /^Stockout Predictions$/i },
      { path: '/expiry', heading: /^Expiry Intelligence$/i },
      { path: '/redistribution', heading: /^Smart Redistribution$/i },
      { path: '/procurement', heading: /^Procurement Planning$/i },
      { path: '/assistant', heading: /AI Decision Intelligence Assistant/i },
      { path: '/analytics', heading: /Reports & Analytics/i },
      { path: '/simulator', heading: /^Scenario Simulator$/i },
    ];
    const allViolations = [];
    for (const r of routes) {
      await page.goto(r.path);
      await expect(page.getByRole('heading', { name: r.heading })).toBeVisible({ timeout: 25000 });
      await expect(page.getByRole('status')).toHaveCount(0, { timeout: 20000 });
      const axeRes = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      if (axeRes.violations.length > 0) {
        allViolations.push({
          path: r.path,
          violations: axeRes.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes.slice(0, 3).map((n) => ({ target: n.target, failureSummary: n.failureSummary })),
          })),
        });
      }
    }
    expect(allViolations, `WCAG violations across routes`).toEqual([]);
  });

  test('fixed sidebar, zero horizontal overflow across pages & screenshots at 1280x720, 1366x768, 1440x900, 1920x1080, 390x844', async ({
    page,
  }) => {
    test.setTimeout(150000);
    const shotDir = process.env.E2E_SCREENSHOT_DIR || '';
    const viewports = [
      { name: '1280x720', width: 1280, height: 720 },
      { name: '1366x768', width: 1366, height: 768 },
      { name: '1440x900', width: 1440, height: 900 },
      { name: '1920x1080', width: 1920, height: 1080 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await expect(page.getByRole('heading', { name: /Supply Network Overview/i })).toBeVisible({
        timeout: 30000,
      });

      await page.evaluate(() => {
        const m = document.getElementById('main-content');
        m.scrollTop = m.scrollHeight;
      });

      const layoutAudit = await page.evaluate(() => {
        const aside = document.querySelector('aside');
        const nav = document.querySelector('aside nav[aria-label="Main navigation"]');
        const main = document.getElementById('main-content');
        const simLink = Array.from(nav.querySelectorAll('a')).find((a) =>
          a.textContent.includes('Scenario Simulator')
        );
        const asideRect = aside.getBoundingClientRect();
        const simRect = simLink.getBoundingClientRect();
        return {
          docScrollW: document.documentElement.scrollWidth,
          mainScrollW: main.scrollWidth,
          mainClientW: main.clientWidth,
          winW: window.innerWidth,
          winH: window.innerHeight,
          asideTop: Math.round(asideRect.top),
          asideBottom: Math.round(asideRect.bottom),
          asideWidth: Math.round(asideRect.width),
          hasCustomScrollClass: nav.classList.contains('sidebar-scroll'),
          navScrollH: nav.scrollHeight,
          navClientH: nav.clientHeight,
          simHeight: Math.round(simRect.height),
          simBottom: Math.round(simRect.bottom),
        };
      });

      expect(layoutAudit.docScrollW).toBeLessThanOrEqual(layoutAudit.winW);
      expect(layoutAudit.mainScrollW).toBeLessThanOrEqual(layoutAudit.mainClientW);
      expect(layoutAudit.asideTop).toBe(0);
      expect(layoutAudit.asideBottom).toBe(layoutAudit.winH);
      expect(layoutAudit.asideWidth).toBeGreaterThanOrEqual(240);
      expect(layoutAudit.asideWidth).toBeLessThanOrEqual(260);
      expect(layoutAudit.hasCustomScrollClass).toBe(true);
      expect(layoutAudit.navScrollH).toBeLessThanOrEqual(layoutAudit.navClientH);
      expect(layoutAudit.simHeight).toBeGreaterThanOrEqual(38);
      expect(layoutAudit.simHeight).toBeLessThanOrEqual(44);
      expect(layoutAudit.simBottom).toBeLessThanOrEqual(layoutAudit.winH);

      await page.evaluate(() => {
        document.getElementById('main-content').scrollTop = 0;
      });
      if (shotDir) {
        await page.screenshot({ path: `${shotDir}/overview-${vp.name}.png`, fullPage: false });
      }
    }

    // Verify zero horizontal overflow across all operational pages at 1280x720
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const [linkName, shotName, headingName] of [
      ['Medicine Inventory', 'inventory-1280x720.png', 'Medicine Inventory'],
      ['Stockout Predictions', 'stockouts-1280x720.png', 'Stockout Predictions'],
      ['Expiry Intelligence', 'expiry-1280x720.png', 'Expiry Intelligence'],
      ['Procurement Planning', 'procurement-1280x720.png', 'Procurement Planning'],
      ['Reports & Analytics', 'analytics-1280x720.png', 'Reports & Analytics'],
      ['Scenario Simulator', 'simulator-1280x720.png', 'Scenario Simulator'],
      ['AI Assistant', 'assistant-1280x720.png', 'AI Decision Intelligence Assistant'],
      ['Smart Redistribution', 'redistribution-before-1280x720.png', 'Smart Redistribution'],
    ]) {
      await page.getByRole('link', { name: linkName }).click();
      await expect(page.getByRole('heading', { name: headingName })).toBeVisible({ timeout: 10000 });
      await expect(page.getByRole('status')).toHaveCount(0, { timeout: 15000 });
      await page.waitForTimeout(200);

      const overflowCheck = await page.evaluate(() => {
        const main = document.getElementById('main-content');
        const tbl = main.querySelector('table');
        return {
          docScrollW: document.documentElement.scrollWidth,
          winW: window.innerWidth,
          mainScrollW: main.scrollWidth,
          mainClientW: main.clientWidth,
          tblRight: tbl ? Math.round(tbl.getBoundingClientRect().right) : 0,
        };
      });
      expect(overflowCheck.docScrollW).toBeLessThanOrEqual(overflowCheck.winW);
      expect(overflowCheck.mainScrollW).toBeLessThanOrEqual(overflowCheck.mainClientW);
      if (overflowCheck.tblRight > 0) {
        expect(overflowCheck.tblRight).toBeLessThanOrEqual(overflowCheck.winW);
      }

      if (shotDir) {
        await page.screenshot({ path: `${shotDir}/${shotName}`, fullPage: false });
      }
      if (linkName === 'AI Assistant' && shotDir) {
        await page.getByLabel(/Ask a supply-chain question/i).fill('Can redistribution prevent the current shortage?');
        await page.getByRole('button', { name: /^Ask$/i }).click();
        await expect(page.getByText(/Before vs\. After Transfer Impact/i).first()).toBeVisible({ timeout: 45000 });
        if (process.env.EXPECT_LIVE_GEMINI === '1') {
          await expect(page.locator('article').first()).toContainText('Gemini-powered intelligence');
        }
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${shotDir}/assistant-response-1280x720.png`, fullPage: false });
      }
    }

    // Smart Redistribution column visibility before & after proposal selection (1280x720 + 1366x768)
    for (const vp of [
      { name: '1280x720', width: 1280, height: 720 },
      { name: '1366x768', width: 1366, height: 768 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expect(page.getByRole('heading', { name: 'Smart Redistribution' })).toBeVisible();
      const thCheck = await page.evaluate(() => {
        const asideRight = Math.round(document.querySelector('aside').getBoundingClientRect().right);
        const headers = Array.from(document.querySelectorAll('table thead th')).map((th) => {
          const r = th.getBoundingClientRect();
          return {
            text: th.textContent.trim(),
            left: Math.round(r.left),
            right: Math.round(r.right),
            width: Math.round(r.width),
          };
        });
        return { asideRight, winW: window.innerWidth, headers };
      });
      expect(thCheck.headers).toHaveLength(8);
      for (const h of thCheck.headers) {
        expect(h.width).toBeGreaterThan(20);
        expect(h.left).toBeGreaterThanOrEqual(thCheck.asideRight);
        expect(h.right).toBeLessThanOrEqual(thCheck.winW);
      }

      const tblBefore = await page.locator('table').first().boundingBox();
      await page.getByRole('button', { name: 'Review Transfer' }).first().click();
      const modal = page.getByRole('dialog');
      await expect(modal).toBeVisible();
      const modalBox = await modal.boundingBox();
      expect(modalBox.width).toBeGreaterThanOrEqual(700);
      expect(modalBox.width).toBeLessThanOrEqual(950);
      expect(modalBox.height).toBeLessThanOrEqual(vp.height * 0.86);
      expect(Math.abs(modalBox.x + modalBox.width / 2 - vp.width / 2)).toBeLessThanOrEqual(24);
      expect(Math.abs(modalBox.y + modalBox.height / 2 - vp.height / 2)).toBeLessThanOrEqual(24);
      const tblAfter = await page.locator('table').first().boundingBox();
      expect(Math.round(tblAfter.width)).toBe(Math.round(tblBefore.width));
      if (shotDir) {
        await page.screenshot({
          path: `${shotDir}/redistribution-modal-${vp.name}.png`,
          fullPage: false,
        });
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }

    // Verify collapsed sidebar displays only the logo emblem icon and expands cleanly
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    await expect(page.locator('aside').getByText('STAY STOCKED. SAVE LIVES.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect(page.locator('aside').getByText('STAY STOCKED. SAVE LIVES.')).toBeVisible();

    // Mobile responsive check (390x844) across Redistribution & Overview stacked cards
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('link', { name: 'Smart Redistribution' }).click();
    await expect(page.getByRole('heading', { name: 'Smart Redistribution' })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('status')).toHaveCount(0, { timeout: 15000 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    );
    expect(mobileOverflow).toBe(true);
    if (shotDir) {
      await page.screenshot({
        path: `${shotDir}/mobile-redistribution-390x844.png`,
        fullPage: false,
      });
    }
  });
});
