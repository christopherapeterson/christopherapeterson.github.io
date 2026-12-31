// All example links still open their original file without JavaScript.
if (typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal) {
  const viewer = document.createElement('dialog');
  viewer.className = 'case-viewer';
  viewer.setAttribute('aria-labelledby', 'case-caption');
  viewer.innerHTML = `
    <form method="dialog" class="case-toolbar">
      <button type="button">Actual size</button>
      <button autofocus>Close</button>
    </form>
    <div class="case-frame" tabindex="0"><img alt=""></div>
    <p id="case-caption"></p>`;
  document.body.append(viewer);

  const zoom = viewer.querySelector('button[type="button"]');
  const frame = viewer.querySelector('.case-frame');
  const image = frame.querySelector('img');
  // The modal renders above everything in the document, including the custom cursor.
  const cursor = document.querySelector('body > .cursor-block');
  viewer.addEventListener('close', () => {
    if (cursor && !viewer.open) document.body.append(cursor);
  });

  function setZoom(full) {
    frame.classList.toggle('full', full);
    zoom.textContent = full ? 'Fit image' : 'Actual size';
    frame.scrollTop = (frame.scrollHeight - frame.clientHeight) / 2;
    frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) / 2;
  }

  zoom.addEventListener('click', () => setZoom(!frame.classList.contains('full')));
  viewer.addEventListener('click', event => {
    if (event.target === frame || event.target === viewer) viewer.close();
  });

  for (const link of document.querySelectorAll('.case-example')) {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const original = link.querySelector('img');
      image.src = link.href;
      image.alt = original.alt;
      viewer.style.setProperty('--tone', getComputedStyle(link).backgroundColor);
      viewer.querySelector('p').textContent = link.nextElementSibling.textContent;
      if (cursor) viewer.append(cursor);
      viewer.showModal();
      setZoom(false);
    });
  }
}
