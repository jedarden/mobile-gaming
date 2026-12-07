// Runtime data fetch — portal builds must inline levels (checker levels-fetch).
export async function loadLevels() {
  const response = await fetch('./levels.json');
  return response.json();
}
