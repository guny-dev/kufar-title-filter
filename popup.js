
const checkbox = document.getElementById("enabled");
const status = document.getElementById("status");

chrome.storage.sync.get({ kufarFilterEnabled: true }, data => {
  checkbox.checked = data.kufarFilterEnabled !== false;
  status.textContent = checkbox.checked ? "Фильтр включён" : "Фильтр выключен";
});

checkbox.addEventListener("change", () => {
  chrome.storage.sync.set({ kufarFilterEnabled: checkbox.checked }, () => {
    status.textContent = checkbox.checked ? "Фильтр включён" : "Фильтр выключен";
  });
});
