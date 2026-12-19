<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import Icon from "@iconify/svelte";
import { url } from "@utils/url-utils.ts";
import { onMount, tick } from "svelte";
import type { SearchResult } from "@/global";

let keywordDesktop = "";
let keywordMobile = "";
let result: SearchResult[] = [];
let isSearching = false;
let pagefindLoaded = false;
let initialized = false;
let activeIndex = -1;
let isDesktopFocused = false;
let desktopInput: HTMLInputElement | null = null;
let mobileInput: HTMLInputElement | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

const fakeResult: SearchResult[] = [
	{
		url: url("/"),
		meta: {
			title: "This Is a Fake Search Result",
		},
		excerpt:
			"Because the search cannot work in the <mark>dev</mark> environment.",
	},
	{
		url: url("/"),
		meta: {
			title: "If You Want to Test the Search",
		},
		excerpt: "Try running <mark>npm build && npm preview</mark> instead.",
	},
];

const closePanel = (returnFocus = false) => {
	const panel = document.getElementById("search-panel");
	panel?.classList.add("float-panel-closed");
	activeIndex = -1;
	if (returnFocus) {
		if (window.innerWidth >= 1024) {
			desktopInput?.blur();
		} else {
			document.getElementById("search-switch")?.focus();
		}
	}
};

const togglePanel = async () => {
	const panel = document.getElementById("search-panel");
	if (!panel) return;
	const willOpen = panel.classList.contains("float-panel-closed");
	panel.classList.toggle("float-panel-closed");
	if (willOpen) {
		await tick();
		mobileInput?.focus();
	} else {
		activeIndex = -1;
	}
};

const setPanelVisibility = (show: boolean, isDesktop: boolean): void => {
	const panel = document.getElementById("search-panel");
	if (!panel || !isDesktop) return;

	if (show) {
		panel.classList.remove("float-panel-closed");
	} else {
		panel.classList.add("float-panel-closed");
		activeIndex = -1;
	}
};

const search = async (keyword: string, isDesktop: boolean): Promise<void> => {
	if (!keyword.trim()) {
		setPanelVisibility(false, isDesktop);
		result = [];
		activeIndex = -1;
		return;
	}

	if (!initialized) {
		return;
	}

	isSearching = true;

	try {
		let searchResults: SearchResult[] = [];

		if (import.meta.env.PROD && pagefindLoaded && window.pagefind) {
			const response = await window.pagefind.search(keyword);
			searchResults = await Promise.all(
				response.results.map((item) => item.data()),
			);
		} else if (import.meta.env.DEV) {
			searchResults = fakeResult;
		} else {
			searchResults = [];
			console.error("Pagefind is not available in production environment.");
		}

		result = searchResults;
		activeIndex = -1;
		setPanelVisibility(result.length > 0, isDesktop);
	} catch (error) {
		console.error("Search error:", error);
		result = [];
		activeIndex = -1;
		setPanelVisibility(false, isDesktop);
	} finally {
		isSearching = false;
	}
};

const scheduleSearch = (keyword: string, isDesktop: boolean) => {
	if (debounceTimer) clearTimeout(debounceTimer);
	if (!keyword.trim()) {
		result = [];
		activeIndex = -1;
		setPanelVisibility(false, isDesktop);
		return;
	}
	debounceTimer = setTimeout(() => {
		search(keyword, isDesktop);
	}, 150);
};

const clearKeyword = (isDesktop: boolean) => {
	if (debounceTimer) clearTimeout(debounceTimer);
	if (isDesktop) {
		keywordDesktop = "";
		desktopInput?.focus();
	} else {
		keywordMobile = "";
		mobileInput?.focus();
	}
	result = [];
	activeIndex = -1;
	setPanelVisibility(false, isDesktop);
};

const scrollActiveIntoView = () => {
	if (activeIndex < 0) return;
	const item = document.querySelector<HTMLElement>(
		`#search-panel [data-search-index="${activeIndex}"]`,
	);
	item?.scrollIntoView({ block: "nearest" });
};

const handleInputKeydown = (e: KeyboardEvent) => {
	if (e.key === "Escape") {
		e.preventDefault();
		closePanel(true);
		return;
	}
	if (result.length === 0) return;

	if (e.key === "ArrowDown") {
		e.preventDefault();
		activeIndex = (activeIndex + 1) % result.length;
		scrollActiveIntoView();
	} else if (e.key === "ArrowUp") {
		e.preventDefault();
		activeIndex = (activeIndex - 1 + result.length) % result.length;
		scrollActiveIntoView();
	} else if (e.key === "Enter" && activeIndex >= 0 && result[activeIndex]) {
		e.preventDefault();
		const link = document.querySelector<HTMLAnchorElement>(
			`#search-panel [data-search-index="${activeIndex}"]`,
		);
		closePanel(true);
		link?.click();
	}
};

const isEditableTarget = (target: EventTarget | null): boolean => {
	if (!(target instanceof HTMLElement)) return false;
	const tag = target.tagName;
	return (
		tag === "INPUT" ||
		tag === "TEXTAREA" ||
		tag === "SELECT" ||
		target.isContentEditable
	);
};

onMount(() => {
	const initializeSearch = () => {
		initialized = true;
		pagefindLoaded =
			typeof window !== "undefined" &&
			!!window.pagefind &&
			typeof window.pagefind.search === "function";
		if (keywordDesktop) search(keywordDesktop, true);
		if (keywordMobile) search(keywordMobile, false);
	};

	const onPagefindReady = () => initializeSearch();
	const onPagefindError = () => initializeSearch();

	if (import.meta.env.DEV) {
		initializeSearch();
	} else {
		document.addEventListener("pagefindready", onPagefindReady);
		document.addEventListener("pagefindloaderror", onPagefindError);

		setTimeout(() => {
			if (!initialized) {
				initializeSearch();
			}
		}, 2000);
	}

	const handleGlobalKeydown = async (e: KeyboardEvent) => {
		const isCmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
		const isSlash =
			e.key === "/" &&
			!e.ctrlKey &&
			!e.metaKey &&
			!e.altKey &&
			!isEditableTarget(e.target);

		if (isCmdK || isSlash) {
			e.preventDefault();
			if (window.innerWidth >= 1024) {
				desktopInput?.focus();
				desktopInput?.select();
				if (keywordDesktop.trim()) search(keywordDesktop, true);
			} else {
				const panel = document.getElementById("search-panel");
				panel?.classList.remove("float-panel-closed");
				await tick();
				mobileInput?.focus();
			}
			return;
		}

		if (e.key === "Escape") {
			const panel = document.getElementById("search-panel");
			if (panel && !panel.classList.contains("float-panel-closed")) {
				e.preventDefault();
				closePanel(true);
			}
		}
	};

	window.addEventListener("keydown", handleGlobalKeydown);

	return () => {
		window.removeEventListener("keydown", handleGlobalKeydown);
		document.removeEventListener("pagefindready", onPagefindReady);
		document.removeEventListener("pagefindloaderror", onPagefindError);
		if (debounceTimer) clearTimeout(debounceTimer);
	};
});

$: if (initialized) {
	scheduleSearch(keywordDesktop, true);
}

$: if (initialized) {
	scheduleSearch(keywordMobile, false);
}
</script>

<!-- search bar for desktop view -->
<div id="search-bar" class="hidden lg:flex relative transition-all items-center h-11 mr-2 rounded-lg
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
">
    <Icon icon="material-symbols:search" class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30"></Icon>
    <input bind:this={desktopInput}
           placeholder="{i18n(I18nKey.search)}"
           bind:value={keywordDesktop}
           on:focus={() => { isDesktopFocused = true; if (keywordDesktop.trim()) search(keywordDesktop, true); }}
           on:blur={() => { isDesktopFocused = false; }}
           on:keydown={handleInputKeydown}
           class="transition-all pl-10 pr-9 text-sm bg-transparent outline-0
         h-full w-48 active:w-64 focus:w-64 text-black/75 dark:text-white/75 placeholder:text-black/35 dark:placeholder:text-white/35"
    >
    {#if keywordDesktop}
        <button type="button" aria-label="清空搜索" on:click={() => clearKeyword(true)}
                class="search-clear-btn absolute right-2 w-6 h-6 rounded-md flex items-center justify-center text-black/40 dark:text-white/40 hover:text-[var(--primary)] hover:bg-black/[0.05] dark:hover:bg-white/10 transition active:scale-90">
            <Icon icon="material-symbols:close-rounded" class="text-[1rem]"></Icon>
        </button>
    {:else if !isDesktopFocused}
        <kbd aria-hidden="true" class="pointer-events-none select-none absolute right-2.5 px-1.5 py-0.5 text-[11px] font-mono leading-none rounded border border-black/10 dark:border-white/15 text-black/35 dark:text-white/35">/</kbd>
    {/if}
</div>

<!-- toggle btn for phone/tablet view -->
<button on:click={togglePanel} aria-label="Search Panel" id="search-switch"
        class="btn-plain scale-animation lg:!hidden rounded-lg w-11 h-11 active:scale-90">
    <Icon icon="material-symbols:search" class="text-[1.25rem]"></Icon>
</button>

<!-- search panel -->
<div id="search-panel" class="float-panel float-panel-closed search-panel absolute md:w-[30rem]
top-20 left-4 md:left-[unset] right-4 shadow-2xl rounded-2xl p-2">

    <!-- search bar inside panel for phone/tablet -->
    <div id="search-bar-inside" class="flex relative lg:hidden transition-all items-center h-11 rounded-xl
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
  ">
        <Icon icon="material-symbols:search" class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30"></Icon>
        <input bind:this={mobileInput}
               placeholder="Search"
               bind:value={keywordMobile}
               on:keydown={handleInputKeydown}
               class="pl-10 pr-9 absolute inset-0 text-sm bg-transparent outline-0
               w-full text-black/75 dark:text-white/75 placeholder:text-black/35 dark:placeholder:text-white/35"
        >
        {#if keywordMobile}
            <button type="button" aria-label="清空搜索" on:click={() => clearKeyword(false)}
                    class="search-clear-btn absolute right-2 z-10 w-6 h-6 rounded-md flex items-center justify-center text-black/40 dark:text-white/40 hover:text-[var(--primary)] transition active:scale-90">
                <Icon icon="material-symbols:close-rounded" class="text-[1rem]"></Icon>
            </button>
        {/if}
    </div>

    <!-- search results -->
    {#each result as item, i}
        <a href={item.url}
           data-search-index={i}
           aria-selected={activeIndex === i}
           on:mouseenter={() => { activeIndex = i; }}
           on:click={() => closePanel(false)}
           class:search-result-active={activeIndex === i}
           class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block
       rounded-xl text-lg px-3 py-2 hover:bg-[var(--btn-plain-bg-hover)] active:bg-[var(--btn-plain-bg-active)]">
            <div class="search-result-title transition text-90 inline-flex font-bold group-hover:text-[var(--primary)]">
                {item.meta.title}<Icon icon="fa6-solid:chevron-right" class="transition text-[0.75rem] translate-x-1 my-auto text-[var(--primary)]"></Icon>
            </div>
            <div class="transition text-sm text-50">
                {@html item.excerpt}
            </div>
        </a>
    {/each}
</div>

<style>
  input:focus {
    outline: 0;
  }
  .search-panel {
    max-height: calc(100vh - 100px);
    overflow-y: auto;
  }
  .search-result-active {
    background-color: var(--btn-plain-bg-hover);
  }
  .search-result-active .search-result-title {
    color: var(--primary);
  }
</style>
