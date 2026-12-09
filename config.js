// Site configuration. Everything here is public; never put secrets in this file.
window.SKILL_CONFIG = {
  SITE_NAME: 'Research Skill Repository',

  // Address of the accounts API (see server/README.md), no trailing slash.
  // Leave empty to run the site without accounts: browsing works and the library stays in this browser.
  API_BASE: 'https://skill-pi-kohl.vercel.app',

  // The GitHub repository that holds the skills, e.g. 'https://github.com/your-org/skill-repository'.
  REPO_URL: 'https://github.com/aladdin-abu-lee/skill',

  // Link to the skill-generation pipeline shown in the author guidelines.
  PIPELINE_URL: '',

  // Allowed values. Keep in step with server/lib/validate.js until both read one domains.json.
  DOMAINS: ['Behavior change', 'Caregiving', 'Clinical care', 'Diet', 'Mental health', 'Personal informatics', 'Physical activity', 'Sleep'],
  STATUSES: ['Published', 'arXiv', 'Under review', 'Under submission'],
  ACTIVATIONS: ['Always on', 'Triggered', 'Safety check'],
};
