const API = "https://doce-encanto-api.site-marketing-ads2026.workers.dev";
let token = "";
let products = [], ingredients = [], movements = [], employees = [], attendance = [], recipes = [], users = [], customers = [], currentImage = "";
let adminAutoRefreshTimer = null, adminRefreshInProgress = false;
const $ = id => document.getElementById(id);
const money = n => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });


function api(path, options = {}) {
  const headers = new Headers(options.headers || {});

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  return fetch(`${API}${path}`, { ...options, headers }).then(async response => {
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const errorMessage = [
        data.error,
        data.details,
        data.detail,
        data.message
      ].filter(Boolean).join(" — ");

      throw new Error(errorMessage || `Erro HTTP ${response.status}`);
    }

    return data;
  });
}

function showNotice(message, error = false) {
  let el = $("apiNotice");
  if (!el) { el = document.createElement("div"); el.id = "apiNotice"; el.className = "api-notice"; document.querySelector(".main")?.prepend(el); }
  el.textContent = message; el.classList.toggle("error", error); el.hidden = false;
  clearTimeout(showNotice.timer); showNotice.timer = setTimeout(() => el.hidden = true, 6000);
}
function moneyValue(v) { return Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function normalizeProduct(p) { return { ...p, kind: "product", price: Number(p.price), stock: Number(p.stock), active: !!p.active, offerPrice: p.offerPrice == null ? null : Number(p.offerPrice) }; }
function normalizeMeasureUnit(value) {
  const u = String(value || "un").trim().toLowerCase().replace(/\./g, "");
  if (["kg", "quilo", "quilos", "quilograma", "quilogramas"].includes(u)) return "kg";
  if (["g", "gr", "grama", "gramas"].includes(u)) return "g";
  if (["l", "litro", "litros"].includes(u)) return "L";
  if (["ml", "mililitro", "mililitros"].includes(u)) return "ml";
  return "un";
}
function measureFactor(unit) { return ["kg", "L"].includes(normalizeMeasureUnit(unit)) ? 1000 : 1; }
function measureDimension(unit) { const u = normalizeMeasureUnit(unit); return ["g", "kg"].includes(u) ? "mass" : ["ml", "L"].includes(u) ? "volume" : "count"; }
function convertMeasure(value, from, to) {
  if (measureDimension(from) !== measureDimension(to)) throw new Error("Unidades incompatíveis.");
  return Number(value || 0) * measureFactor(from) / measureFactor(to);
}
function normalizeIngredient(p) { return { ...p, kind: "ingredient", price: Number(p.price), stock: Number(p.stock), active: !!p.active, packQty: Number(p.packQty || 1), baseUnit: normalizeMeasureUnit(p.baseUnit) }; }
async function loadAll() {
  const results = await Promise.allSettled([
    api("/api/admin/products"),
    api("/api/admin/ingredients"),
    api("/api/admin/employees"),
    api("/api/admin/recipes"),
    api("/api/admin/users"),
    api("/api/admin/clients")
  ]);

  const [p, i, e, r, u, c] = results;

  if (p.status === "fulfilled") {
    products = (p.value.products || []).map(normalizeProduct);
  } else {
    showNotice("Não foi possível carregar os produtos: " + p.reason.message, true);
  }

  if (i.status === "fulfilled") {
    ingredients = (i.value.ingredients || []).map(normalizeIngredient);
  } else {
    showNotice("Não foi possível carregar os ingredientes: " + i.reason.message, true);
  }

  if (r.status === "fulfilled") {
    recipes = r.value.recipes || [];
  } else {
    recipes = [];
    showNotice("Não foi possível carregar as receitas. Execute a migração SQL de custos e publique o Worker atualizado. " + r.reason.message, true);
  }

  if (e.status === "fulfilled") {
    employees = e.value.employees || [];
  } else {
    employees = [];
    $("employeesRows").innerHTML =
      `<tr><td colspan="6">Erro ao carregar funcionários: ${esc(e.reason.message)}</td></tr>`;

    showNotice(
      "Não foi possível carregar os funcionários. Verifique a configuração do Worker e do D1.",
      true
    );
  }

  if (u.status === "fulfilled") {
    users = u.value.users || [];
  } else {
    users = [];
    $("usersRows").innerHTML = `<tr><td colspan="6">Erro ao carregar usuários: ${esc(u.reason.message)}</td></tr>`;
    showNotice("Não foi possível carregar as contas de usuários: " + u.reason.message, true);
  }

  if (c.status === "fulfilled") {
    customers = c.value.clients || [];
  } else {
    customers = [];
    $("customersRows").innerHTML = `<tr><td colspan="4">Erro ao carregar clientes: ${esc(c.reason.message)}</td></tr>`;
    showNotice("Não foi possível carregar os compradores: " + c.reason.message, true);
  }

  render();

  if (e.status === "fulfilled") {
    await loadAttendance();
  } else {
    $("attendanceRows").innerHTML =
      '<tr><td colspan="5">Não foi possível carregar os registros enquanto a API de funcionários estiver com erro.</td></tr>';
  }
}
function switchView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  $("view-" + name)?.classList.add("active");
  document.querySelectorAll("[data-view]").forEach(a => a.classList.toggle("active", a.dataset.view === name));
  const labels = { dashboard: "Visão geral", produtos: "Produtos finais", ingredientes: "Matérias-primas", custos: "Custos de produção", pedidos: "Pedidos", clientes: "Clientes", funcionarios: "Funcionários", usuarios: "Usuários", relatorios: "Relatórios" };
  $("viewTitle").textContent = labels[name] || name;
}
document.querySelectorAll("[data-view]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); switchView(a.dataset.view); }));
function formatIngredientStock(item) {
  const packages = Number(item.stock || 0);
  const content = packages * Number(item.packQty || 1);
  const unit = normalizeMeasureUnit(item.baseUnit);
  const fmt = n => Number(n || 0).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
  return `${fmt(content)} ${unit} <small class="stock-detail">(${fmt(packages)} ${esc(item.packName || "embalagem")}(s))</small>`;
}

function renderTables() {
  $("productsRows").innerHTML = products.map(p => `<tr><td><div class="item-name"><div class="thumb">${p.image ? `<img src="${p.image}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:9px">` : "🍰"}</div><b>${esc(p.name)}</b></div></td><td>${esc(p.category || "—")}</td><td>${money(p.price)}</td><td>${p.offer && p.offerPrice ? `<span class="pill">${money(p.offerPrice)}</span>` : "—"}</td><td>${p.stock} ${esc(p.stockUnit || "un.")}</td><td>${p.active ? "Ativo" : "Inativo"}</td><td><button class="action" data-edit="product" data-id="${p.id}">Editar</button> <button class="action danger" data-delete="product" data-id="${p.id}">×</button></td></tr>`).join("") || '<tr><td colspan="7">Nenhum produto cadastrado.</td></tr>';
  $("ingredientsRows").innerHTML = ingredients.map(p => `<tr><td><div class="item-name"><div class="thumb">🌾</div><b>${esc(p.name)}</b></div></td><td>${esc(p.packName || p.stockUnit || "unidade")}</td><td>${p.packQty || 1} ${esc(p.baseUnit || "")}</td><td>${money(p.price)}</td><td><small>${ingredientUnitCostLabel(p)}</small></td><td>${formatIngredientStock(p)}</td><td><button class="action" data-edit="ingredient" data-id="${p.id}">Editar</button> <button class="action danger" data-delete="ingredient" data-id="${p.id}">×</button></td></tr>`).join("") || '<tr><td colspan="7">Nenhum ingrediente cadastrado.</td></tr>';
}
function renderDashboard() {
  $("kProducts").textContent = products.filter(p => p.active).length;
  $("kIngredients").textContent = ingredients.length;
  const stockGroups = { mass: 0, volume: 0, count: 0 };
  ingredients.forEach(x => {
    const unit = normalizeMeasureUnit(x.baseUnit);
    const available = Number(x.stock || 0) * Number(x.packQty || 1);
    if (measureDimension(unit) === "mass") stockGroups.mass += convertMeasure(available, unit, "g");
    else if (measureDimension(unit) === "volume") stockGroups.volume += convertMeasure(available, unit, "ml");
    else stockGroups.count += available;
  });
  const fmt = n => Number(n || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  const massParts = ingredients.filter(x => ["kg", "g"].includes(normalizeMeasureUnit(x.baseUnit)));
  const volumeParts = ingredients.filter(x => ["L", "ml"].includes(normalizeMeasureUnit(x.baseUnit)));
  const countParts = ingredients.filter(x => normalizeMeasureUnit(x.baseUnit) === "un");
  const summaries = [];
  if (massParts.length) summaries.push(`${fmt(stockGroups.mass >= 1000 ? stockGroups.mass / 1000 : stockGroups.mass)} ${stockGroups.mass >= 1000 ? "kg" : "g"} (peso)`);
  if (volumeParts.length) summaries.push(`${fmt(stockGroups.volume >= 1000 ? stockGroups.volume / 1000 : stockGroups.volume)} ${stockGroups.volume >= 1000 ? "L" : "ml"} (volume)`);
  if (countParts.length) summaries.push(`${fmt(stockGroups.count)} un. (insumos)`);
  const finishedUnits = products.reduce((sum, product) => sum + Number(product.stock || 0), 0);
  if (products.length) summaries.push(`${fmt(finishedUnits)} un. (produtos)`);
  $("kStock").textContent = summaries.length ? summaries.join(" · ") : "Sem saldo";
  $("kMoves").textContent = "—";
  // O gráfico compara quantidade de cadastros, não saldos de unidades incompatíveis.
  const ti = ingredients.length, tp = products.length, sum = ti + tp, pct = sum ? Math.round(ti / sum * 100) : 0;
  $("stockDonut").style.background = `conic-gradient(#31c8e5 0 ${pct}%,#ed799c ${pct}% 100%)`;
  $("donutPercent").textContent = pct + "%";
  $("donutIngredients").textContent = ti;
  $("donutProducts").textContent = tp;
  $("movementChart").innerHTML = '<p class="muted">O painel de movimentações administrativas será conectado na próxima atualização da API.</p>';
  const all = [...ingredients, ...products];
  $("lowStock").innerHTML = all.filter(x => Number(x.stock) <= 3).map(x => `<p class="between"><span>${esc(x.name)}</span><b>${x.kind === "ingredient" ? formatIngredientStock(x) : `${x.stock} ${esc(x.stockUnit || "un.")}`}</b></p>`).join("") || '<p class="muted">Nenhum item com estoque baixo.</p>';
  $("popularList").innerHTML = products.slice().sort((a,b) => a.name.localeCompare(b.name)).slice(0,4).map(x => `<p class="between"><span>${esc(x.name)}</span><b>${x.stock} ${esc(x.stockUnit || "un.")}</b></p>`).join("") || '<p class="muted">Cadastre produtos para começar.</p>';
  $("ingredientValue").textContent = money(ingredients.reduce((s,x) => s + x.price*x.stock,0));
  $("productValue").textContent = money(products.reduce((s,x) => s + x.price*x.stock,0));
}
function ingredientUnitCost(ingredient) {
  const packQty = Number(ingredient.packQty || 0);
  return packQty > 0 ? Number(ingredient.price || 0) / packQty : 0;
}
function moneyMeasure(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 6 });
}
function ingredientUnitCostLabel(ingredient) {
  const unit = normalizeMeasureUnit(ingredient.baseUnit);
  const cost = ingredientUnitCost(ingredient);
  if (unit === "kg") return `${moneyMeasure(cost)}/kg · ${moneyMeasure(cost / 1000)}/g`;
  if (unit === "L") return `${moneyMeasure(cost)}/L · ${moneyMeasure(cost / 1000)}/ml`;
  if (unit === "g") return `${moneyMeasure(cost)}/g · ${moneyMeasure(cost * 1000)}/kg`;
  if (unit === "ml") return `${moneyMeasure(cost)}/ml · ${moneyMeasure(cost * 1000)}/L`;
  return `${moneyMeasure(cost)}/un.`;
}
function recipeTotals(recipe) {
  const yieldQty = Math.max(Number(recipe?.yieldQuantity || 1), 0.000001);
  const ingredientTotal = (recipe?.items || []).reduce((sum, row) => {
    const ing = ingredients.find(x => String(x.id) === String(row.ingredientId));
    return sum + (ing ? ingredientUnitCost(ing) * Number(row.quantity || 0) : 0);
  }, 0);
  const packaging = Number(recipe?.packagingCost || 0);
  return { ingredientTotal, packaging, totalPerUnit: (ingredientTotal / yieldQty) + packaging, ingredientPerUnit: ingredientTotal / yieldQty };
}
function renderCosts() {
  const configured = products.filter(p => recipes.some(r => String(r.productId) === String(p.id)));
  const totals = configured.map(p => recipeTotals(recipes.find(r => String(r.productId) === String(p.id))));
  $("costConfigured").textContent = configured.length;
  $("costIngredientCount").textContent = ingredients.length;
  $("costPending").textContent = Math.max(0, products.length - configured.length);
  $("costAverage").textContent = money(totals.length ? totals.reduce((s, x) => s + x.totalPerUnit, 0) / totals.length : 0);
  $("costRows").innerHTML = products.map(product => {
    const recipe = recipes.find(r => String(r.productId) === String(product.id));
    if (!recipe) return `<tr><td><span class="cost-product-name">${esc(product.name)}</span></td><td>—</td><td>—</td><td>—</td><td>—</td><td>${money(product.price)}</td><td>—</td><td><button class="action" data-recipe-edit="${esc(product.id)}">Configurar</button></td></tr>`;
    const t = recipeTotals(recipe);
    const margin = Number(product.price || 0) - t.totalPerUnit;
    const marginPct = Number(product.price || 0) > 0 ? margin / Number(product.price) * 100 : 0;
    return `<tr><td><span class="cost-product-name">${esc(product.name)}</span><span class="cost-sub">${recipe.items.length} ingrediente(s)</span></td><td>${Number(recipe.yieldQuantity)} un.</td><td>${money(t.ingredientPerUnit)}</td><td>${money(t.packaging)}</td><td><b>${money(t.totalPerUnit)}</b></td><td>${money(product.price)}</td><td class="${margin >= 0 ? "cost-positive" : "cost-negative"}">${money(margin)}<span class="cost-sub">${marginPct.toFixed(1).replace(".", ",")}%</span></td><td><button class="action" data-recipe-edit="${esc(product.id)}">Editar</button></td></tr>`;
  }).join("") || '<tr><td colspan="8">Cadastre produtos finais para configurar suas receitas.</td></tr>';
}
function recipeUnitOptions(ingredient, selected = "") {
  if (!ingredient) return '<option value="">—</option>';
  const dimension = measureDimension(ingredient.baseUnit);
  const units = dimension === "mass" ? ["g", "kg"] : dimension === "volume" ? ["ml", "L"] : ["un"];
  const preferred = normalizeMeasureUnit(selected || ingredient.baseUnit);
  return units.map(unit => `<option value="${unit}" ${unit === preferred ? "selected" : ""}>${unit}</option>`).join("");
}
function addRecipeLine(item = {}) {
  const wrap = document.createElement("div");
  wrap.className = "recipe-line";
  const options = ingredients.map(ing => `<option value="${esc(ing.id)}" ${String(item.ingredientId) === String(ing.id) ? "selected" : ""}>${esc(ing.name)} · ${ingredientUnitCostLabel(ing)}</option>`).join("");
  const selectedIngredient = ingredients.find(ing => String(ing.id) === String(item.ingredientId));
  wrap.innerHTML = `<div class="field ingredient-choice"><label>Ingrediente</label><select class="recipe-ingredient" required><option value="">Selecione</option>${options}</select></div><div class="field"><label>Quantidade usada</label><input class="recipe-quantity" type="number" min="0.0001" step="0.0001" required value="${item.quantity ?? ""}" placeholder="Ex.: 600"></div><div class="field"><label>Unidade</label><select class="recipe-unit">${recipeUnitOptions(selectedIngredient, selectedIngredient?.baseUnit)}</select></div><button type="button" class="action danger remove-recipe-line" title="Remover ingrediente">×</button>`;
  $("recipeIngredientRows").append(wrap);
  const ingredientSelect = wrap.querySelector(".recipe-ingredient");
  const unitSelect = wrap.querySelector(".recipe-unit");
  ingredientSelect.addEventListener("change", () => {
    const ing = ingredients.find(x => String(x.id) === ingredientSelect.value);
    unitSelect.innerHTML = recipeUnitOptions(ing, ing?.baseUnit);
    updateRecipePreview();
  });
  wrap.querySelectorAll("input,select").forEach(el => el.addEventListener("input", updateRecipePreview));
  wrap.querySelector(".remove-recipe-line").onclick = () => { wrap.remove(); updateRecipePreview(); };
  updateRecipePreview();
}
function updateRecipePreview() {
  const yieldQty = Math.max(Number($("recipeForm").elements.yieldQuantity.value || 1), 0.000001);
  let ingredientTotal = 0;
  document.querySelectorAll(".recipe-line").forEach(line => {
    const ing = ingredients.find(x => String(x.id) === line.querySelector(".recipe-ingredient").value);
    if (ing) {
      const quantity = Number(line.querySelector(".recipe-quantity").value || 0);
      const unit = line.querySelector(".recipe-unit").value || ing.baseUnit;
      try { ingredientTotal += ingredientUnitCost(ing) * convertMeasure(quantity, unit, ing.baseUnit); }
      catch { /* combinação incompatível será rejeitada pelo Worker ao salvar */ }
    }
  });
  const packaging = Number($("recipeForm").elements.packagingCost.value || 0);
  $("recipeLiveCost").textContent = money((ingredientTotal + packaging * yieldQty) / yieldQty);
  $("recipeLiveBreakdown").textContent = `Ingredientes/un.: ${money(ingredientTotal / yieldQty)} · Embalagem/un.: ${money(packaging)}`;
}
function openRecipeEditor(productId = "") {
  if (!products.length) { showNotice("Cadastre primeiro um produto final.", true); return; }
  if (!ingredients.length) { showNotice("Cadastre primeiro os ingredientes e seus preços/conteúdos de embalagem.", true); return; }
  const form = $("recipeForm");
  form.reset();
  $("recipeProduct").innerHTML = products.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  const selected = productId || products[0].id;
  $("recipeProduct").value = selected;
  const existing = recipes.find(r => String(r.productId) === String(selected));
  form.elements.yieldQuantity.value = existing?.yieldQuantity ?? 1;
  form.elements.packagingCost.value = existing?.packagingCost ?? 0;
  $("recipeIngredientRows").innerHTML = "";
  (existing?.items?.length ? existing.items : [{ ingredientId: "", quantity: "" }]).forEach(addRecipeLine);
  $("recipeTitle").textContent = existing ? "Editar ficha técnica" : "Configurar receita";
  $("recipeFeedback").textContent = "";
  $("recipeDialog").showModal();
  updateRecipePreview();
}
$("addRecipe").onclick = () => openRecipeEditor();
$("closeRecipe").onclick = () => $("recipeDialog").close();
$("addRecipeIngredient").onclick = () => addRecipeLine();
$("recipeProduct").onchange = () => {
  const selected = $("recipeProduct").value;
  const existing = recipes.find(r => String(r.productId) === String(selected));
  $("recipeForm").elements.yieldQuantity.value = existing?.yieldQuantity ?? 1;
  $("recipeForm").elements.packagingCost.value = existing?.packagingCost ?? 0;
  $("recipeIngredientRows").innerHTML = "";
  (existing?.items?.length ? existing.items : [{ ingredientId: "", quantity: "" }]).forEach(addRecipeLine);
  $("recipeTitle").textContent = existing ? "Editar ficha técnica" : "Configurar receita";
  updateRecipePreview();
};
$("recipeForm").elements.yieldQuantity.addEventListener("input", updateRecipePreview);
$("recipeForm").elements.packagingCost.addEventListener("input", updateRecipePreview);
$("recipeForm").onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const productId = form.elements.productId.value;
  const items = [...document.querySelectorAll(".recipe-line")].map(line => {
    const ingredientId = line.querySelector(".recipe-ingredient").value;
    const ing = ingredients.find(x => String(x.id) === String(ingredientId));
    const quantity = Number(line.querySelector(".recipe-quantity").value);
    const unit = line.querySelector(".recipe-unit").value || ing?.baseUnit;
    return { ingredientId, quantity, unit };
  });
  if (!items.length || items.some(x => !x.ingredientId || !Number.isFinite(x.quantity) || x.quantity <= 0)) {
    $("recipeFeedback").textContent = "Adicione ao menos um ingrediente e informe quantidades maiores que zero.";
    return;
  }
  const button = form.querySelector('[type="submit"]'); button.disabled = true; $("recipeFeedback").textContent = "Salvando ficha técnica...";
  try {
    await api(`/api/admin/products/${encodeURIComponent(productId)}/recipe`, { method: "PUT", body: JSON.stringify({ yieldQuantity: Number(form.elements.yieldQuantity.value), packagingCost: Number(form.elements.packagingCost.value), items }) });
    $("recipeDialog").close(); await loadAll(); showNotice("Ficha técnica salva. Custos recalculados com os preços atuais dos ingredientes.");
  } catch (err) { $("recipeFeedback").textContent = err.message; } finally { button.disabled = false; }
};

function renderEmployees() {
  const active = employees.filter(e => Number(e.active) === 1);
  $("employeeTotal").textContent = employees.length;
  $("employeeActive").textContent = active.length;
  $("employeeManagers").textContent = active.filter(e => e.role === "manager").length;
  $("employeeStaff").textContent = active.filter(e => e.role === "employee").length;
  $("employeesRows").innerHTML = employees.map(e => `<tr>
    <td><b>${esc(e.name)}</b></td><td>${esc(e.username)}</td>
    <td>${e.role === "manager" ? "Gerente" : "Funcionário comum"}</td>
    <td><span class="employee-status ${Number(e.active) === 1 ? "active" : "inactive"}">${Number(e.active) === 1 ? "Ativo" : "Desativado"}</span></td>
    <td>${e.created_at ? new Date(e.created_at.replace(" ", "T") + (e.created_at.endsWith("Z") ? "" : "Z")).toLocaleDateString("pt-BR") : "—"}</td>
    <td class="employee-actions"><button class="action" data-employee-edit="${esc(e.id)}">Editar</button><button class="action ${Number(e.active) === 1 ? "danger" : ""}" data-employee-toggle="${esc(e.id)}" data-active="${Number(e.active) === 1 ? "1" : "0"}">${Number(e.active) === 1 ? "Desativar" : "Ativar"}</button></td>
  </tr>`).join("") || '<tr><td colspan="6">Nenhum funcionário cadastrado.</td></tr>';
}
async function loadAttendance() {
  const notice = $("attendanceNotice");
  try {
    const data = await api("/api/admin/attendance");
    attendance = data.attendance || [];
    $("attendanceRows").innerHTML = attendance.map(a => `<tr><td>${esc(a.employee_name || a.name || "—")}</td><td>${esc(a.date || "—")}</td><td>${esc(a.clock_in || a.entry_time || "—")}</td><td>${esc(a.clock_out || a.exit_time || "—")}</td><td>${esc(a.duration || "—")}</td></tr>`).join("") || '<tr><td colspan="5">Nenhum registro de entrada ou saída.</td></tr>';
    notice.textContent = "Registros de frequência carregados.";
    notice.classList.remove("notice-pending");
  } catch (err) {
    attendance = [];
    $("attendanceRows").innerHTML = '<tr><td colspan="5">A rota de frequência ainda não está disponível no Worker.</td></tr>';
    notice.textContent = "A área de frequência está pronta no painel, mas o Worker atual ainda não registra horários de entrada/saída nem possui GET /api/admin/attendance. É necessário atualizar o Worker para habilitar os horários reais.";
    notice.classList.add("notice-pending");
  }
}
function render() {
  renderTables();
  renderDashboard();
  renderEmployees();
  renderCosts();
  $("customersRows").innerHTML = customers.map(c => `<tr>
    <td><b>${esc(c.name || "—")}</b></td>
    <td>${esc(c.email || "—")}</td>
    <td>${esc(c.phone || "—")}</td>
    <td>${c.created_at ? new Date(String(c.created_at).replace(" ", "T") + (String(c.created_at).endsWith("Z") ? "" : "Z")).toLocaleDateString("pt-BR") : "—"}</td>
  </tr>`).join("") || '<tr><td colspan="4">Nenhum comprador cadastrado. Clientes aparecerão aqui quando houver compras registradas.</td></tr>';

  const activeUsers = users.filter(u => (u.account_status || "active") === "active");
  $("usersTotal").textContent = users.length;
  $("usersActive").textContent = activeUsers.length;
  $("usersInactive").textContent = users.length - activeUsers.length;
  const lastAccess = users.map(u => u.last_login_at).filter(Boolean).sort().pop();
  $("usersLastAccess").textContent = lastAccess
    ? new Date(String(lastAccess).replace(" ", "T") + (String(lastAccess).endsWith("Z") ? "" : "Z")).toLocaleDateString("pt-BR")
    : "—";

  $("usersRows").innerHTML = users.map(u => {
    const active = (u.account_status || "active") === "active";
    const created = u.created_at ? new Date(String(u.created_at).replace(" ", "T") + (String(u.created_at).endsWith("Z") ? "" : "Z")).toLocaleDateString("pt-BR") : "—";
    const last = u.last_login_at ? new Date(String(u.last_login_at).replace(" ", "T") + (String(u.last_login_at).endsWith("Z") ? "" : "Z")).toLocaleString("pt-BR") : "Nunca";
    return `<tr>
      <td><b>${esc(u.name || "—")}</b></td>
      <td>${esc(u.email || u.username || "—")}</td>
      <td>${created}</td>
      <td>${last}</td>
      <td><span class="employee-status ${active ? "active" : "inactive"}">${active ? "Ativo" : "Desativado"}</span></td>
      <td><button class="action ${active ? "danger" : ""}" data-user-toggle="${esc(u.id)}" data-active="${active ? "1" : "0"}">${active ? "Desativar" : "Ativar"}</button></td>
    </tr>`;
  }).join("") || '<tr><td colspan="6">Nenhuma conta de usuário cadastrada.</td></tr>';
}
function esc(v) { return String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function openEditor(kind, item = null) {
  // Aceita somente os dois tipos de cadastro existentes.
  if (kind !== "product" && kind !== "ingredient") {
    showNotice("Tipo de cadastro inválido.", true);
    return;
  }

  const f = $("itemForm");
  f.reset();
  currentImage = item?.image || "";
  f.elements.kind.value = kind;
  f.elements.id.value = item?.id || "";

  const isIngredient = kind === "ingredient";

  $("formTitle").textContent = (item ? "Editar " : "Cadastrar ") +
    (isIngredient ? "matéria-prima" : "produto final");

  // Cada tipo de item mostra somente os campos que lhe pertencem.
  $("ingredientFields").classList.toggle("hidden", !isIngredient);
  $("productCategoryField").classList.toggle("hidden", isIngredient);
  f.elements.category.required = !isIngredient;
  f.elements.category.disabled = isIngredient;
  f.elements.category.value = isIngredient ? "" : (item?.category || "");

  $("offerToggleWrap").classList.toggle("hidden", isIngredient);
  $("offerToggle").checked = !isIngredient && !!item?.offer;
  $("offerFields").classList.toggle("hidden", isIngredient || !item?.offer);

  f.elements.active.checked = item?.active !== false;
  if (isIngredient && !item) f.elements.baseUnit.value = "un";
  const stockLabel = f.elements.stock.closest(".field")?.querySelector("label");
  if (stockLabel) stockLabel.firstChild.textContent = isIngredient ? "Estoque inicial (embalagens) " : "Estoque inicial ";

  ["name", "description", "price", "stock", "packName", "packQty", "baseUnit", "stockUnit", "offerPrice"].forEach(k => {
    if (f.elements[k] && item?.[k] !== undefined) {
      f.elements[k].value = k === "baseUnit" ? normalizeMeasureUnit(item[k]) : item[k];
    }
  });

  $("imagePreview").classList.toggle("hidden", !currentImage);
  if (currentImage) $("imagePreview").src = currentImage;

  $("itemDialog").showModal();
}
$("addProduct").onclick = () => openEditor("product"); $("addIngredient").onclick = () => openEditor("ingredient"); $("closeItem").onclick = () => $("itemDialog").close();
$("offerToggle").onchange = () => $("offerFields").classList.toggle("hidden", !$("offerToggle").checked);
$("itemForm").elements.imageFile.onchange = e => { const file = e.target.files[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { $("imagePreview").src = reader.result; $("imagePreview").classList.remove("hidden"); }; reader.readAsDataURL(file); };
async function uploadSelectedImage(file, category) {
  const fd = new FormData();

  fd.append("file", file);
  fd.append("category", category);

  const data = await api("/api/admin/images/upload", {
    method: "POST",
    body: fd
  });

  return data.image?.url || "";
}
$("itemForm").onsubmit = async e => {
  e.preventDefault();

  const f = e.target;
  const d = Object.fromEntries(new FormData(f));
  const kind = f.elements.kind.value;
  const isIngredient = kind === "ingredient";

  // Não permite enviar um tipo diferente dos dois fluxos válidos.
  if (kind !== "ingredient" && kind !== "product") {
    showNotice("Tipo de cadastro inválido.", true);
    return;
  }

  // Matérias-primas sempre recebem a categoria fixa "Ingredientes".
  // Produtos finais precisam escolher uma categoria própria.
  const productCategories = ["Bolos", "Doces", "Sobremesas"];
  if (!isIngredient && !productCategories.includes(d.category)) {
    showNotice("Selecione uma categoria válida para o produto final.", true);
    return;
  }

  const item = {
    name: (d.name || "").trim(),
    description: d.description || "",
    category: isIngredient ? "Ingredientes" : d.category,
    price: Number(d.price),
    stock: Number(d.stock),
    active: f.elements.active.checked,
    image: currentImage,
    stockUnit: d.stockUnit || (isIngredient ? d.packName : "un.")
  };
  if (isIngredient) {
    Object.assign(item, {
      packName: d.packName || "unidade",
      packQty: Number(d.packQty) || 1,
      baseUnit: normalizeMeasureUnit(d.baseUnit || "un")
    });
  } else {
    Object.assign(item, {
      offer: f.elements.offer.checked,
      offerPrice: f.elements.offer.checked ? Number(d.offerPrice) : null
    });
  }
  const file = f.elements.imageFile.files[0]; const btn = f.querySelector('[type="submit"]'); btn.disabled = true;
  try {
    if (file) {
  const imageCategory = isIngredient ? "ingredient" : "product";
  item.image = await uploadSelectedImage(file, imageCategory);
}
    const base = isIngredient ? "/api/admin/ingredients" : "/api/admin/products"; const id = d.id;
    await api(id ? `${base}/${encodeURIComponent(id)}` : base, { method: id ? "PATCH" : "POST", body: JSON.stringify(item) });
    $("itemDialog").close(); await loadAll(); showNotice("Item salvo no banco de dados.");
  } catch (err) { showNotice(err.message, true); } finally { btn.disabled = false; }
};
document.addEventListener("click", async e => {
  const recipeEdit = e.target.closest("[data-recipe-edit]");
  if (recipeEdit) openRecipeEditor(recipeEdit.dataset.recipeEdit);

  const userToggle = e.target.closest("[data-user-toggle]");
  if (userToggle) {
    const id = userToggle.dataset.userToggle;
    const currentlyActive = userToggle.dataset.active === "1";
    const user = users.find(x => String(x.id) === String(id));
    const action = currentlyActive ? "desativar" : "reativar";
    if (!confirm(`Deseja ${action} a conta de ${user?.name || "este usuário"}?${currentlyActive ? " As sessões ativas serão encerradas." : ""}`)) return;
    userToggle.disabled = true;
    try {
      await api(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !currentlyActive })
      });
      await loadAll();
      showNotice(currentlyActive ? "Conta de usuário desativada." : "Conta de usuário reativada.");
    } catch (err) {
      showNotice(err.message, true);
      userToggle.disabled = false;
    }
    return;
  }

  const edit = e.target.closest("[data-edit]"), del = e.target.closest("[data-delete]");
  if (edit) { const list = edit.dataset.edit === "ingredient" ? ingredients : products; const item = list.find(x => String(x.id) === edit.dataset.id); if (item) openEditor(edit.dataset.edit, item); }
  if (del && confirm("Deseja excluir este item do catálogo?")) { try { const base = del.dataset.delete === "ingredient" ? "/api/admin/ingredients" : "/api/admin/products"; await api(`${base}/${encodeURIComponent(del.dataset.id)}`, { method: "DELETE" }); await loadAll(); showNotice("Item excluído."); } catch (err) { showNotice(err.message, true); } }
});

// GERENCIAMENTO DE FUNCIONÁRIOS
function openEmployeeEditor(item = null) {
  const form = $("employeeForm");
  form.reset();
  form.elements.id.value = item?.id || "";
  form.elements.name.value = item?.name || "";
  form.elements.username.value = item?.username || "";
  form.elements.username.disabled = !!item;
  form.elements.role.value = item?.role || "employee";
  form.elements.active.checked = item ? Number(item.active) === 1 : true;
  form.elements.password.value = "";
  form.elements.password.required = !item;
  $("employeeFormTitle").textContent = item ? "Editar funcionário" : "Novo funcionário";
  $("employeePasswordLabel").textContent = item ? "Nova senha (opcional)" : "Senha inicial";
  $("employeePasswordHint").textContent = item ? "Deixe em branco para manter a senha atual. Se alterar, use pelo menos 10 caracteres." : "Mínimo de 10 caracteres.";
  $("employeeFeedback").textContent = "";
  $("employeeDialog").showModal();
}
$("addEmployee").onclick = () => openEmployeeEditor();
$("closeEmployee").onclick = () => $("employeeDialog").close();
$("refreshAttendance").onclick = loadAttendance;
$("employeeForm").onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const id = form.elements.id.value;
  const password = form.elements.password.value;
  const body = {
    name: form.elements.name.value.trim(),
    role: form.elements.role.value,
    active: form.elements.active.checked
  };
  if (!id) {
    body.username = form.elements.username.value.trim().toLowerCase();
    body.password = password;
  } else if (password) {
    body.password = password;
  }
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  $("employeeFeedback").textContent = "Salvando...";
  try {
    await api(id ? `/api/admin/employees/${encodeURIComponent(id)}` : "/api/admin/employees", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(body)
    });
    $("employeeDialog").close();
    await loadAll();
    showNotice(id ? "Funcionário atualizado." : "Funcionário cadastrado.");
  } catch (err) {
    $("employeeFeedback").textContent = err.message;
  } finally {
    button.disabled = false;
  }
};
document.addEventListener("click", async event => {
  const edit = event.target.closest("[data-employee-edit]");
  const toggle = event.target.closest("[data-employee-toggle]");
  if (edit) {
    const employee = employees.find(x => String(x.id) === edit.dataset.employeeEdit);
    if (employee) openEmployeeEditor(employee);
  }
  if (toggle) {
    const id = toggle.dataset.employeeToggle;
    const currentlyActive = toggle.dataset.active === "1";
    const employee = employees.find(x => String(x.id) === id);
    const action = currentlyActive ? "desativar" : "reativar";
    if (!confirm(`Deseja ${action} o acesso de ${employee?.name || "este funcionário"}?`)) return;
    toggle.disabled = true;
    try {
      await api(`/api/admin/employees/${encodeURIComponent(id)}`, {
        method: "PATCH", body: JSON.stringify({ active: !currentlyActive })
      });
      await loadAll();
      showNotice(currentlyActive ? "Acesso do funcionário desativado." : "Acesso do funcionário reativado.");
    } catch (err) {
      showNotice(err.message, true);
      toggle.disabled = false;
    }
  }
});

// Atualização automática em segundo plano, sem recarregar a página.
async function refreshAdminInBackground() {
  if (!token || adminRefreshInProgress || document.hidden) return;
  adminRefreshInProgress = true;
  try {
    await loadAll();
  } catch (error) {
    console.warn("Falha na atualização automática do Admin:", error);
  } finally {
    adminRefreshInProgress = false;
  }
}
function startAdminAutoRefresh() {
  if (adminAutoRefreshTimer) clearInterval(adminAutoRefreshTimer);
  adminAutoRefreshTimer = setInterval(refreshAdminInBackground, 30000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshAdminInBackground();
  });
  window.addEventListener("focus", refreshAdminInBackground);
}

// Login: token mantido somente na memória desta página.
const gate = document.createElement("section"); gate.className = "auth-gate"; gate.id = "authGate"; gate.innerHTML = `<form class="auth-card" id="adminLogin"><div class="brand">DE<span>✦</span></div><p class="muted">DOCE ENCANTO · ADMIN</p><h1>Acesso administrativo</h1><label>Senha administrativa<input name="secret" type="password" required autocomplete="current-password" placeholder="Digite sua senha"></label><p id="loginError" class="login-error"></p><button class="primary" type="submit">Entrar no painel</button></form>`; document.body.append(gate);
$("adminLogin").onsubmit = async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const btn = form.querySelector("button");

  btn.disabled = true;
  $("loginError").textContent = "";

  try {
    const data = await fetch(`${API}/api/admin/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        secret: form.elements.secret.value
      })
    }).then(async response => {
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(result.error || "Falha no login.");
      }

      return result;
    });

    token = data.token;
    gate.remove();
    startAdminAutoRefresh();

    // O login já foi concluído.
    // Erros de carregamento não devem voltar para o formulário de login.
    try {
      await loadAll();
    } catch (err) {
      showNotice(
        "Login realizado, mas houve um erro ao carregar o painel: " + err.message,
        true
      );
    }

  } catch (err) {
    const loginError = $("loginError");

    if (loginError) {
      loginError.textContent = err.message;
    }

  } finally {
    btn.disabled = false;
  }
};
const topUser = document.querySelector(".topbar .row"); if (topUser) { const out = document.createElement("button"); out.className = "action"; out.textContent = "Sair"; out.onclick = () => { token = ""; if (adminAutoRefreshTimer) clearInterval(adminAutoRefreshTimer); location.reload(); }; topUser.append(out); }
