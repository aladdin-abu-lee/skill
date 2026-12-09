// Site configuration. Everything here is public; never put secrets in this file.
window.SKILL_CONFIG = {
  SITE_NAME: 'Research Skill Repository',

  // Address of the accounts API (see server/README.md), no trailing slash.
  // Leave empty to run the site without accounts: browsing works and the library stays in this browser.
  API_BASE: 'https://skill-pi-kohl.vercel.app',

  // The GitHub repository that holds the skills, e.g. 'https://github.com/your-org/skill-repository'.
  REPO_URL: 'https://github.com/aladdin-abu-lee/skill',

  // Branch the site is built from. Used for links to skill files on GitHub.
  REPO_BRANCH: 'main',

  // Link to the skill-generation pipeline shown in the author guidelines.
  PIPELINE_URL: '',

  // Allowed statuses, domains, and activations are defined once, in server/lib/validate.js.
  // scripts/build-index.mjs copies them into skills.json, which the site reads.
};
