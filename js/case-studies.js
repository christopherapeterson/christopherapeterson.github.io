// All example links still open their original file without JavaScript.
if (typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal) {
  const viewer = document.createElement('dialog');
  viewer.className = 'case-viewer';
  viewer.setAttribute('aria-label', 'Enlarged image');
  viewer.innerHTML = `
    <button type="button" class="case-dismiss" aria-label="Close image" autofocus>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 4L20 20M20 4L4 20" stroke="currentColor" stroke-width="1.8"/>
      </svg>
    </button>
    <img alt="">`;
  document.body.append(viewer);

  const image = viewer.querySelector('img');
  // The modal renders above everything in the document, including the custom cursor.
  const cursor = document.querySelector('body > .cursor-block');
  viewer.addEventListener('close', () => {
    if (cursor && !viewer.open) document.body.append(cursor);
  });

  viewer.addEventListener('click', event => {
    if (event.target !== image) viewer.close();
  });

  for (const link of document.querySelectorAll('.case-example')) {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const original = link.querySelector('img');
      image.src = link.href;
      image.alt = original.alt;
      if (cursor) viewer.append(cursor);
      viewer.showModal();
    });
  }
}
