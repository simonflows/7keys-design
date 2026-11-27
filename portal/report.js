for (const link of document.querySelectorAll('[data-report-version]')) {
  link.href = './?version=' + encodeURIComponent(link.dataset.reportVersion);
}
