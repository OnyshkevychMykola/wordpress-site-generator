(function () {
	var nodes = document.querySelectorAll(".stat-number-value");
	if (!nodes.length || !("IntersectionObserver" in window)) {
		return;
	}
	if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
		return;
	}

	function parseStat(text) {
		var match = String(text).trim().match(/^(\d+)([\s\S]*)$/);
		if (!match) {
			return null;
		}
		return { value: parseInt(match[1], 10), suffix: match[2] };
	}

	function easeOut(progress) {
		return 1 - Math.pow(1 - progress, 3);
	}

	function run(element, stat) {
		var duration = 1200;
		var start = performance.now();
		function frame(now) {
			var progress = Math.min(1, (now - start) / duration);
			element.textContent = Math.round(stat.value * easeOut(progress)) + stat.suffix;
			if (progress < 1) {
				requestAnimationFrame(frame);
			}
		}
		requestAnimationFrame(frame);
	}

	var observer = new IntersectionObserver(function (entries) {
		entries.forEach(function (entry) {
			if (!entry.isIntersecting) {
				return;
			}
			var element = entry.target;
			var stat = parseStat(element.textContent);
			observer.unobserve(element);
			if (stat) {
				run(element, stat);
			}
		});
	}, { threshold: 0.6 });

	nodes.forEach(function (element) {
		observer.observe(element);
	});
})();
