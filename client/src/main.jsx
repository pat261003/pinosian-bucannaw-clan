import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  GitFork,
  Users,
  Search,
  Plus,
  ArrowUpRight,
  ChevronRight,
  ChevronDown,
  X,
  Heart,
  MapPin,
  Calendar,
  Maximize,
  Leaf,
  Check,
  RefreshCw,
  Trash2,
  Link as LinkIcon,
} from "lucide-react";

import "./style.css";
import HierarchyTree from "./HierarchyTree.jsx";
import FamilyBatch from "./FamilyBatch.jsx";
import LifeStatus from "./LifeStatus.jsx";
import PrintFamily from "./PrintFamily.jsx";
const API = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
async function api(path, options = {}) {
  const r = await fetch(API + "/api" + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  let data;
  try {
    data = await r.json();
  } catch {
    throw new Error(
      "The server returned an unexpected response. Check the API address.",
    );
  }
  if (!r.ok)
    throw Object.assign(new Error(data.error || "Request failed."), data, {
      status: r.status,
    });
  return data;
}
const name = (p) =>
  p?.full_name ||
  [p?.first_name, p?.middle_name, p?.last_name, p?.suffix]
    .filter(Boolean)
    .join(" ") ||
  `Unknown member · ${p?.id?.slice(0, 8) || "new"}`;
const date = (s) =>
  s
    ? new Date(s.slice(0, 10) + "T00:00:00").toLocaleDateString(undefined, {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "Not recorded";
function Avatar({ person, large = false }) {
  return (
    <span
      className={
        "avatar " +
        (large ? "large " : "") +
        (person?.gender === "Female" ? "rose" : "")
      }
    >
      {person?.first_name?.[0]}
      {person?.last_name?.[0]}
      {!person?.first_name && !person?.last_name && "?"}
    </span>
  );
}
function Modal({ title, close, children, fullscreen = false }) {
  const ref = useRef();
  useEffect(() => {
    const old = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (fullscreen)
      document.documentElement.requestFullscreen?.().catch(() => {});
    return () => {
      document.body.style.overflow = previousOverflow;
      if (fullscreen && document.fullscreenElement)
        document.exitFullscreen?.().catch(() => {});
      if (dialog.open) dialog.close();
      old?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={fullscreen ? "fullscreen-tree" : undefined}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal-head">
        <h2>{title}</h2>
        <button
          className="icon"
          aria-label={fullscreen ? "Exit full screen" : "Close dialog"}
          onClick={close}
        >
          <X size={21} />
          {fullscreen && "Exit full screen"}
        </button>
      </div>
      {children}
    </dialog>
  );
}
function App() {
  const [fullScreen, setFullScreen] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [treeStyle, setTreeStyle] = useState("outline");
  const [stats, setStats] = useState(null),
    [list, setList] = useState({ items: [], total: 0 }),
    [query, setQuery] = useState(""),
    [offset, setOffset] = useState(0),
    [selected, setSelected] = useState(null),
    [tree, setTree] = useState(null),
    [unionId, setUnionId] = useState(""),
    [childOffset, setChildOffset] = useState(0),
    [modal, setModal] = useState(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [version, setVersion] = useState(0),
    [loading, setLoading] = useState(true),
    [branch, setBranch] = useState(""),
    [branches, setBranches] = useState([]),
    [clans, setClans] = useState([]),
    [clanId, setClanId] = useState(""),
    [searchAll, setSearchAll] = useState(false);
  const [heads, setHeads] = useState([]);
  const refresh = () => setVersion((v) => v + 1);
  const initialFocus = useRef(false);
  useEffect(() => {
    let live = true,
      lastRevision = null,
      lastActivity = Date.now(),
      checking = false;
    const check = async () => {
      if (
        document.visibilityState === "hidden" ||
        checking ||
        Date.now() - lastActivity > 120000
      )
        return;
      checking = true;
      try {
        const { revision } = await api("/revision");
        if (!live) return;
        if (lastRevision !== null && lastRevision !== revision)
          setVersion((v) => v + 1);
        lastRevision = revision;
      } catch {
        /* Normal data requests show connection errors. */
      } finally {
        checking = false;
      }
    };
    const active = () => {
      const wasIdle = Date.now() - lastActivity > 120000;
      lastActivity = Date.now();
      if (wasIdle) check();
    };
    const resume = () => {
      lastActivity = Date.now();
      check();
    };
    window.addEventListener("pointerdown", active);
    window.addEventListener("keydown", active);
    window.addEventListener("scroll", active, { passive: true });
    check();
    const timer = setInterval(check, 10000);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("pointerdown", active);
      window.removeEventListener("keydown", active);
      window.removeEventListener("scroll", active);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  useEffect(() => {
    let live = true;
    setLoading(true);
    const timer = setTimeout(
      () =>
        Promise.all([
          api("/stats"),
          api(
            `/persons?q=${encodeURIComponent(query)}&offset=${offset}&limit=24${branch && !clans.length ? "&branch=" + branch : ""}${clanId && !searchAll ? "&clan=" + clanId : ""}`,
          ),
          api("/branches?limit=100"),
          api("/heads"),
          api("/clans"),
        ])
          .then(([s, l, b, heads, clanList]) => {
            if (live) {
              setStats(s);
              setList(l);
              setBranches(b.items);
              setHeads(heads.map((head) => ({ ...head, is_clan_head: true })));
              setClans(clanList);
              if (!initialFocus.current) {
                initialFocus.current = true;
                if (heads.length && !selected) setSelected(heads[0].id);
              }
              setError("");
            }
          })
          .catch((e) => {
            if (live) {
              setError(e.message);
            }
          })
          .finally(() => {
            if (live) setLoading(false);
          }),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, offset, version, branch, clanId, searchAll]);
  useEffect(() => {
    if (!selected) {
      setTree(null);
      return;
    }
    let live = true;
    api(
      `/tree/${selected}?union=${unionId}&offset=${childOffset}&limit=12${clanId ? "&clan=" + clanId : ""}`,
    )
      .then((t) => {
        if (live) setTree(t);
      })
      .catch((e) => {
        if (!live) return;
        if (e.status === 404) {
          setTree(null);
          setSelected(null);
          setNotice(
            "This person has been removed from the shared family tree.",
          );
        } else setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [selected, unionId, childOffset, version, clanId]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);
  const pendingDetails = useRef(null);
  const [batchGroup, setBatchGroup] = useState(null);
  const focus = (id, showDetails = true) => {
    if (heads.some((head) => head.id === id)) {
      setClanId("");
      setSearchAll(false);
    }
    pendingDetails.current =
      showDetails && matchMedia("(max-width: 1100px)").matches ? id : null;
    setSelected(id);
    setUnionId("");
    setChildOffset(0);
    setShowMembers(false);
    setQuery("");
    setError("");
  };
  function openClan(id) {
    focus(id || heads[0]?.id, false);
    setClanId(id);
    setOffset(0);
    setSearchAll(false);
    document.querySelector(".workspace")?.scrollIntoView({ block: "start" });
  }
  function openSearchResult(person) {
    if (clans.length && !person.visible_clan_ids?.includes(clanId)) {
      setClanId(person.visible_clan_ids?.[0] || "");
      setSearchAll(false);
    }
    focus(person.id);
  }
  const add = (relation = null, other = null) => {
    if (clans.length && (!p || p.is_clan_head || !p.visible_clan_ids?.length)) {
      const picker = document.querySelector(".clan-picker");
      picker?.focus();
      picker?.scrollIntoView({ block: "start" });
      return;
    }
    if (p?.is_clan_founder) relation = "child";
    setModal(
      relation
        ? { type: "person", relation, person: p, other }
        : { type: "choose", person: p },
    );
  };
  const saved = (p) => {
    setModal(null);
    refresh();
    if (p?.id) focus(p.id);
    setNotice("Saved to the family tree. Everyone can see this update.");
  };
  function openBatch(person, partner = null, single = false) {
    setModal({ type: "batch", person, partner, single });
  }
  function showBatchGroup(batch) {
    setBatchGroup(batch);
    focus(batch.parent_id, false);
    refresh();
  }
  function closeBatch(batch) {
    setModal(null);
    if (batch) {
      showBatchGroup(batch);
      pendingDetails.current = batch.parent_id;
    }
  }
  const p = tree?.person?.id === selected ? tree.person : null;
  const route = p?.tree_path;
  const activeClan = clans.find((clan) => clan.id === clanId);
  const canAdd =
    p && (!clans.length || (!p.is_clan_head && p.visible_clan_ids?.length));
  const treeRoot =
    !p || p.is_clan_head
      ? heads[0]
      : route
        ? [...clans, ...heads].find((h) => h.id === route.members[0].id) ||
          heads[0]
        : p;
  const treeLocation = route?.members.map((member) => member.id) || [];
  useEffect(() => {
    if (!p || pendingDetails.current !== p.id || fullScreen) return;
    pendingDetails.current = null;
    const panel = document.querySelector(".person-detail");
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "start" });
  }, [p, fullScreen]);
  return (
    <div className="app">
      {fullScreen && (
        <Modal
          title="Family tree"
          fullscreen
          close={() => setFullScreen(false)}
        >
          <HierarchyTree
            rosterLocked={clans.length > 0}
            root={treeRoot}
            location={treeLocation}
            routePages={route?.pages}

            selected={selected}
            ancestors={p?.ancestor_ids || []}
            style="generations"
            version={version}
            api={api}
            focus={(id) => {
              focus(id, false);
            }}
          />
        </Modal>
      )}
      {printing && (
        <PrintFamily
          api={api}
          person={p || heads[0]}
          close={() => setPrinting(false)}
        />
      )}
      <main>
        <header className="single-header">
          <a
            className="brand"
            href="/"
            aria-label="Pinosian Bucannaw Clan home"
          >
            <img
              className="mobile-clan-brand"
              src="/clan-logo.png"
              alt="Pinosian Bucannaw Clan"
            />
          </a>
          <h1>Family tree</h1>
          <button className="primary" onClick={() => add()}>
            <Plus size={18} /> Add family member
          </button>
        </header>
        {clans.length > 0 && (
          <section
            className="clan-picker"
            aria-labelledby="choose-clan-heading"
            tabIndex={-1}
          >
            <p className="founding-names">{heads.map(name).join(" and ")}</p>
            <h2 id="choose-clan-heading">Choose your clan</h2>
            <div className="clan-options">
              <button aria-pressed={!clanId} onClick={() => openClan("")}>
                All six clans
              </button>
              {clans.map((clan) => (
                <button
                  key={clan.id}
                  aria-pressed={clan.id === clanId}
                  onClick={() => openClan(clan.id)}
                >
                  <span>
                    {name(clan)
                      .split(/(?=\()/)
                      .map((part, i) => (
                        <React.Fragment key={i}>
                          {i > 0 && <wbr />}
                          {part}
                        </React.Fragment>
                      ))}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
        {(!clans.length || activeClan) && (
          <section
            className="getting-started"
            aria-label="How to add your family"
          >
            <p>
              {activeClan ? (
                <>
                  <strong>{name(activeClan)} clan.</strong> Find your parent
                  first. If they’re missing, add them under their parent. Then
                  add yourself and your children.
                </>
              ) : (
                <>
                  <strong>To add family:</strong> 1. Search for a relative. 2.
                  Select their name. 3. Choose <strong>Add a relative</strong>,
                  then save their details.
                </>
              )}
            </p>
          </section>
        )}
        <section className="workspace">
          {activeClan && (
            <h2 className="active-clan">{name(activeClan)} clan</h2>
          )}
          <div className="toolbar">
            <label className="search">
              <Search size={18} />
              <input
                placeholder={
                  activeClan && !searchAll
                    ? "Search the " + name(activeClan) + " clan…"
                    : "Search all clans…"
                }
                aria-label="Search family members"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setOffset(0);
                }}
              />
              {query && (
                <button
                  className="icon"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                >
                  <X size={15} />
                </button>
              )}
            </label>
            {activeClan && (
              <label className="clan-scope">
                <input
                  type="checkbox"
                  checked={searchAll}
                  onChange={(e) => {
                    setSearchAll(e.target.checked);
                    setOffset(0);
                  }}
                />{" "}
                Search all clans
              </label>
            )}
            <button
              onClick={() => setShowMembers(!showMembers)}
              aria-expanded={showMembers}
            >
              <Users size={18} />
              {showMembers ? "Hide member list" : "Browse all members"}
            </button>
            {heads.length > 0 && (
              <button
                onClick={() => {
                  focus(heads[0].id, false);
                  document.querySelector(".workspace")?.scrollIntoView();
                }}
              >
                Back to clan heads
              </button>
            )}
          </div>
          {error && (
            <div className="error" role="alert">
              {error}
              <button onClick={refresh}>
                <RefreshCw size={15} />
                Try again
              </button>
            </div>
          )}
          {(query || showMembers || !selected) && stats && (
            <div className="directory">
              <div className="directory-head">
                <div>
                  <h2>{query ? "Search results" : "Family members"}</h2>
                  <p>
                    {list.total} {list.total === 1 ? "person" : "people"}
                    {query ? " matching your search" : " in the family"}
                  </p>
                </div>
                {!clans.length && (
                  <select
                    aria-label="Filter by family root"
                    value={branch}
                    onChange={(e) => {
                      setBranch(e.target.value);
                      setOffset(0);
                    }}
                  >
                    <option value="">All family roots</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {name(b)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="member-grid">
                {list.items.map((person) => (
                  <button
                    className="member-card"
                    key={person.id}
                    onClick={() => openSearchResult(person)}
                  >
                    <Avatar person={person} />
                    <div>
                      <strong>{name(person)}</strong>
                      <span>{date(person.birth_date)}</span>
                      <LifeStatus status={person.life_status} />
                      {person.search_path?.length > 0 && (
                        <small>
                          {person.search_path
                            .map(
                              (member) =>
                                member.name +
                                (member.partner ? " (partner)" : ""),
                            )
                            .join(" → ")}
                        </small>
                      )}
                      <small>
                        Generation {person.generation} ·{" "}
                        {person.branches.length}{" "}
                        {person.branches.length === 1 ? "root" : "roots"}
                      </small>
                    </div>
                    <ArrowUpRight size={17} />
                  </button>
                ))}
              </div>
              {list.total === 0 && (
                <p className="no-results">
                  No matching family members. Try another name.
                </p>
              )}
              <Pager
                offset={offset}
                total={list.total}
                size={24}
                change={setOffset}
              />
            </div>
          )}
          {loading && !stats ? (
            <div className="loading">
              Loading family members… This may take up to a minute.
            </div>
          ) : stats?.members === 0 && !error ? (
            <div className="empty">
              <div className="empty-art">
                <span className="twig t1" />
                <span className="twig t2" />
                <span className="twig t3" />
                <span className="art-node n1">
                  <Users size={25} />
                </span>
                <span className="art-node n2">
                  <Heart size={18} />
                </span>
                <span className="art-node n3">
                  <Leaf size={21} />
                </span>
                <span className="art-node n4">
                  <Plus size={18} />
                </span>
              </div>
              <h2>Start Your Family Tree</h2>
              <p>
                No family members have been added yet.
                <br />
                Choose Add First Family Member to begin.
              </p>
              <button className="primary" onClick={() => add()}>
                <Plus size={18} /> Add First Family Member
              </button>
              <span className="empty-hint">
                Begin with yourself, a parent, or a family head.
              </span>
            </div>
          ) : selected ? (
            <div className="explorer">
              <div className="tree-area">
                {p ? (
                  <>
                    <div className="focus-actions">
                      <div>
                        <small>You are viewing</small>
                        <strong>{name(p)}</strong>
                      </div>
                      {canAdd && (
                        <button className="primary" onClick={() => add()}>
                          <Plus size={16} />
                          {p.is_clan_founder
                            ? "Add a child of " + name(p)
                            : "Add a relative"}
                        </button>
                      )}
                      <button
                        onClick={() => {
                          const details =
                            document.querySelector(".person-detail");
                          details?.focus({ preventScroll: true });
                          details?.scrollIntoView({ block: "start" });
                        }}
                      >
                        See their details <ChevronDown size={15} />
                      </button>
                    </div>
                    <div className="tree-tools" aria-label="Tree controls">
                      <button onClick={() => setFullScreen(true)}>
                        <Maximize size={18} />
                        Full screen
                      </button>
                      <button onClick={() => setPrinting(true)}>
                        Print family tree
                      </button>
                      <button
                        onClick={() =>
                          setTreeStyle(
                            treeStyle === "outline" ? "generations" : "outline",
                          )
                        }
                      >
                        {treeStyle === "outline"
                          ? "Visual tree"
                          : "Family list"}
                      </button>
                    </div>
                    {route?.members.length > 1 && (
                      <p className="family-path">
                        <strong>Family path</strong>{" "}
                        {route.members
                          .map(
                            (member) =>
                              member.name +
                              (member.partner ? " (partner)" : ""),
                          )
                          .join(" → ")}
                      </p>
                    )}
                    {!route && (
                      <p className="field-help">
                        Showing {name(p)}’s family. This family has no recorded
                        path from the clan heads.
                      </p>
                    )}
                    <HierarchyTree
                      rosterLocked={clans.length > 0}
                      root={treeRoot}
                      location={treeLocation}
                      routePages={route?.pages}

                      selected={p.id}
                      ancestors={p.ancestor_ids}
                      style={treeStyle}
                      version={version}
                      api={api}
                      focus={focus}
                      addBatch={openBatch}
                      addChild={(person, other) =>
                        setModal({
                          type: "person",
                          relation: "child",
                          person,
                          other,
                        })
                      }
                    />
                    <div className="canvas-legend">
                      <span>
                        <i /> Parent & child
                      </span>
                      <span>
                        <i className="partner-line" /> Partnership
                      </span>
                      <small>
                        {treeStyle === "outline"
                          ? "Open arrows to explore"
                          : "Drag to explore · Pinch to zoom"}
                      </small>
                    </div>
                  </>
                ) : (
                  <div className="loading">Loading this family…</div>
                )}
              </div>
              {p && (
                <aside
                  className="person-detail"
                  tabIndex={-1}
                  aria-label="Selected family member details"
                >
                  <div className="person-top">
                    <Avatar person={p} large />
                    {!p.is_clan_founder && (
                      <button
                        className="text-button"
                        onClick={() => setModal({ type: "person", edit: p })}
                      >
                        Edit <ArrowUpRight size={14} />
                      </button>
                    )}
                  </div>
                  <h2>{name(p)}</h2>
                  {!p.is_clan_head && !p.is_clan_founder && (
                    <div className="person-corrections">
                      <button
                        onClick={() => setModal({ type: "move", person: p })}
                      >
                        <GitFork size={17} />
                        Change parents / family
                      </button>
                      <button
                        className="delete-person"
                        onClick={() => setModal({ type: "delete", person: p })}
                      >
                        <Trash2 size={17} />
                        Delete person
                      </button>
                    </div>
                  )}
                  <span className="tag">Generation {p.generation}</span>
                  <LifeStatus status={p.life_status} />
                  <div className="facts">
                    <span>
                      <Calendar size={16} />
                      {date(p.birth_date)}
                    </span>
                    <span>
                      <Users size={16} />
                      {p.gender}
                    </span>
                    <span>
                      <MapPin size={16} />
                      {p.current_location || "Location not recorded"}
                    </span>
                  </div>
                  {canAdd && (
                    <div className="relative-actions">
                      <span className="section-label">ADD RELATIVE</span>
                      <div>
                        <button onClick={() => add("child")}>
                          <Plus size={14} />
                          {p.is_clan_founder
                            ? "Add a child of " + name(p)
                            : "Child"}
                        </button>
                        {!!p.visible_clan_ids?.length && (
                          <button onClick={() => openBatch(p)}>
                            Enter several children
                          </button>
                        )}
                        {!p.is_clan_head && !p.is_clan_founder && (
                          <button onClick={() => add("parent")}>
                            <Plus size={14} />
                            Parent
                          </button>
                        )}
                        {!p.is_clan_head && !p.is_clan_founder && (
                          <button onClick={() => add("spouse")}>
                            <Plus size={14} />
                            Partner
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <DetailSection title="Parents">
                    {p.parents.length ? (
                      p.parents.map((parent) => (
                        <div className="parent-row" key={parent.id}>
                          <button
                            className="person-link"
                            onClick={() => openSearchResult(parent)}
                          >
                            {name(parent)}
                            <ChevronRight size={15} />
                          </button>
                          {!parent.is_clan_head && !p.is_clan_founder && (
                            <button
                              className="icon"
                              aria-label={
                                "Remove parent link to " + name(parent)
                              }
                              onClick={() =>
                                setModal({
                                  type: "remove",
                                  id: parent.relationship_id,
                                })
                              }
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="muted">No parents recorded · Family root</p>
                    )}
                  </DetailSection>
                  {p.parents.length === 1 && (
                    <ReviewParentButton
                      person={p}
                      version={version}
                      open={(parent) =>
                        setModal({ type: "review-parent", person: p, parent })
                      }
                    />
                  )}
                  <DetailSection
                    title={
                      p.is_clan_founder
                        ? "Children"
                        : `Spouses / Partners (${p.families.filter((f) => f.partner).length})`
                    }
                  >
                    {p.families.length ? (
                      p.families.map((f) => (
                        <div className="family-card" key={f.id || "single"}>
                          {f.partner ? (
                            <button
                              className="person-link"
                              onClick={() => openSearchResult(f.partner)}
                            >
                              {name(f.partner)}
                              <ArrowUpRight size={14} />
                            </button>
                          ) : (
                            <strong>
                              {p.is_clan_founder
                                ? "Children of " + name(p)
                                : "One known parent"}
                            </strong>
                          )}
                          <FamilyChildren
                            key={p.id + String(f.id) + version}
                            family={f}
                            personId={p.id}
                            startOpen={
                              batchGroup?.parent_id === p.id &&
                              batchGroup?.family_id === (f.id || null)
                            }
                            focus={focus}
                          />
                          {canAdd && (
                            <div>
                              <button
                                onClick={() =>
                                  add("child", f.partner?.id || "single")
                                }
                              >
                                <Plus size={13} />
                                {f.partner
                                  ? "Add child to this couple"
                                  : "Add child"}
                              </button>
                              {!!p.visible_clan_ids?.length && (
                                <button
                                  onClick={() =>
                                    openBatch(p, f.partner, !f.partner)
                                  }
                                >
                                  Enter several children
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="muted">
                        {p.is_clan_founder
                          ? "No children recorded yet."
                          : "No partnerships recorded."}
                      </p>
                    )}
                  </DetailSection>
                  <DetailSection title="Family roots">
                    <p className="muted">
                      {p.branch_names.map((b) => b.name).join(" · ")}
                    </p>
                  </DetailSection>
                  <DetailSection title="Birth place">
                    <p className="muted">{p.birth_place || "Not recorded"}</p>
                  </DetailSection>
                  {p.notes && (
                    <DetailSection title="Notes">
                      <p className="notes">{p.notes}</p>
                    </DetailSection>
                  )}
                </aside>
              )}
            </div>
          ) : null}
        </section>
      </main>
      {notice && (
        <div className="toast" role="status">
          <Check size={18} />
          {notice}
        </div>
      )}

      {modal?.type === "batch" && (
        <FamilyBatch
          {...modal}
          Modal={Modal}
          MovePerson={MovePerson}
          api={api}
          close={closeBatch}
          onSaved={showBatchGroup}
          viewGroup={closeBatch}
        />
      )}
      {modal?.type === "choose" && (
        <AddChooser
          clan={clanId}
          guided={clans.length > 0}
          person={modal.person}
          close={() => setModal(null)}
          choose={(person, relation) =>
            setModal({ type: "person", person, relation })
          }
        />
      )}
      {modal?.type === "delete" && (
        <DeletePerson
          person={modal.person}
          close={() => setModal(null)}
          done={() => {
            setModal(null);
            setSelected(null);
            setTree(null);
            setQuery("");
            setOffset(0);
            setShowMembers(true);
            refresh();
            setNotice(
              "Person deleted. Their other relatives are still in the tree.",
            );
          }}
        />
      )}
      {modal?.type === "review-parent" && (
        <ReviewParent
          {...modal}
          close={() => setModal(null)}
          done={() => saved(modal.person)}
        />
      )}
      {modal?.type === "move" && (
        <MovePerson
          person={modal.person}
          close={() => setModal(null)}
          done={() => {
            setModal(null);
            refresh();
            setNotice(
              "Family connection corrected. Their children and partners are unchanged.",
            );
          }}
        />
      )}
      {modal?.type === "person" && (
        <PersonForm
          {...modal}
          close={() => {
            setModal(null);
            refresh();
          }}
          saved={saved}
          focus={(id) => {
            setModal(null);
            focus(id);
          }}
        />
      )}
      {modal?.type === "remove" && (
        <RemoveLink
          id={modal.id}
          close={() => setModal(null)}
          done={() => saved()}
        />
      )}
    </div>
  );
}
function DetailSection({ title, children }) {
  return (
    <section className="detail-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
function Pager({ offset, total, size, change }) {
  return total > size ? (
    <div className="pager">
      <button
        disabled={!offset}
        onClick={() => change(Math.max(0, offset - size))}
      >
        Previous
      </button>
      <span>
        {offset + 1}–{Math.min(offset + size, total)} of {total}
      </span>
      <button
        disabled={offset + size >= total}
        onClick={() => change(offset + size)}
      >
        Next
      </button>
    </div>
  ) : null;
}
function FamilyChildren({ family, personId, focus, startOpen = false }) {
  const [open, setOpen] = useState(startOpen),
    [result, setResult] = useState(null),
    [offset, setOffset] = useState(0),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    api(
      `/persons/${personId}/children?union=${family.id || "single"}&offset=${offset}&limit=10`,
    )
      .then((r) => {
        if (live) {
          setResult(r);
          setError("");
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [open, offset, personId, family.id]);
  return (
    <section className="family-children">
      <button
        className="children-toggle"
        disabled={!family.child_count}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {family.child_count} {family.child_count === 1 ? "child" : "children"}
        {family.partner ? " together" : ""}
        <ChevronDown size={13} />
      </button>
      {open && (
        <div>
          {error ? (
            <p role="alert">{error}</p>
          ) : result ? (
            <>
              {result.items.map((c) => (
                <button
                  className="person-link"
                  key={c.id}
                  onClick={() => focus(c.id)}
                >
                  {name(c)}
                  <ChevronRight size={12} />
                </button>
              ))}
              <Pager
                offset={offset}
                total={result.total}
                size={10}
                change={setOffset}
              />
            </>
          ) : (
            <p>Loading children…</p>
          )}
        </div>
      )}
    </section>
  );
}
function PersonPicker({ value, onChange, exclude = [], clan = "" }) {
  const [q, setQ] = useState(""),
    [results, setResults] = useState([]),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const t = setTimeout(
      () =>
        api(
          "/search?q=" +
            encodeURIComponent(q) +
            "&limit=20" +
            (clan ? "&clan=" + clan : ""),
        )
          .then((r) => {
            if (live) {
              setResults(r.items);
              setError("");
            }
          })
          .catch((e) => {
            if (live) setError(e.message);
          }),
      200,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, clan]);
  return (
    <div className="picker">
      <label>
        Find an existing member
        <input
          placeholder="Search by name"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="picker-results">
        {results
          .filter((p) => !exclude.includes(p.id))
          .map((p) => (
            <button
              type="button"
              className={value === p.id ? "picked" : ""}
              key={p.id}
              onClick={() => onChange(p.id, p)}
            >
              {name(p)}
              <small>{date(p.birth_date)}</small>
              {value === p.id && <Check size={15} />}
            </button>
          ))}
      </div>
    </div>
  );
}
function AddChooser({ person, close, choose, clan, guided }) {
  const [headIds, setHeadIds] = useState([]);
  useEffect(() => {
    api("/heads")
      .then((h) => setHeadIds(h.map((p) => p.id)))
      .catch(() => {});
  }, []);
  const [selected, setSelected] = useState(person?.id || ""),
    [changing, setChanging] = useState(!person),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const proceed = async (relation) => {
    setBusy(true);
    setError("");
    try {
      const relative = await api("/persons/" + selected);
      if (
        guided &&
        (relative.is_clan_head ||
          !relative.visible_clan_ids?.length ||
          (relative.is_clan_founder && relation !== "child"))
      )
        throw Error(
          "Choose a member of a clan. From a clan founder, you can only add a child.",
        );
      choose(relative, relation);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Who would you like to add?" close={close}>
      <p className="form-intro">
        Start with someone already in the tree. This keeps your family connected
        to the right people.
      </p>
      {changing ? (
        <PersonPicker
          value={selected}
          onChange={setSelected}
          clan={clan}
          exclude={guided ? headIds : []}
        />
      ) : (
        <div className="chosen-person">
          <Avatar person={person} />
          <strong>{name(person)}</strong>
          <button onClick={() => setChanging(true)}>Choose someone else</button>
        </div>
      )}
      <p className="choice-question">The person I want to add is their…</p>
      <div className="relationship-options">
        {[
          ["child", "Child", "Their son or daughter"],
          ["parent", "Parent", "Their mother or father"],
          ["spouse", "Partner", "Their husband, wife, or partner"],
        ]
          .filter(
            ([type]) =>
              type === "child" ||
              !(
                (guided && type === "parent") ||
                headIds.includes(selected) ||
                (selected === person?.id && person?.is_clan_head)
              ),
          )
          .map(([type, label, help]) => (
            <button
              key={type}
              disabled={!selected || busy}
              onClick={() => proceed(type)}
            >
              <Plus size={18} />
              <span>
                <strong>{label}</strong>
                <small>{help}</small>
              </span>
              <ChevronRight size={18} />
            </button>
          ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!guided && (
        <>
          <button className="standalone-add" onClick={() => choose(null, null)}>
            I don’t know their family connection yet
          </button>
          <p className="muted">
            This adds a separate person. You can connect them to relatives
            later.
          </p>
        </>
      )}
    </Modal>
  );
}
function ParentChoice({
  person,
  preferred,
  previous,
  createdParent,
  create,
  confirm,
  reviewChild,
  correctionChild,
}) {
  const [fresh, setFresh] = useState(null);
  const [choice, setChoice] = useState("");
  const [existing, setExisting] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const continueButton = useRef(null);
  useEffect(() => {
    let active = true;
    api("/persons/" + person.id)
      .then((result) => {
        if (!active) return;
        const partners = result.families.filter((f) => f.partner);
        setFresh(result);
        setChoice(
          result.is_clan_founder
            ? "single"
            : partners.some((f) => f.partner.id === preferred)
              ? preferred
              : preferred === "single" && !reviewChild
                ? "single"
                : partners.length === 1
                  ? partners[0].partner.id
                  : "",
        );
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [person.id, preferred, attempt]);
  useEffect(() => {
    const picked = createdParent || previous;
    if (picked) {
      setExisting(picked);
      setChoice("existing");
    }
  }, [createdParent, previous, fresh]);
  useEffect(() => {
    if (fresh) {
      const button = continueButton.current;
      if (button?.disabled)
        button.closest(".parent-step")?.querySelector("input")?.focus();
      else button?.focus();
    }
  }, [fresh]);
  if (!fresh)
    return error ? (
      <p role="alert">
        {error}{" "}
        <button
          onClick={() => {
            setError("");
            setAttempt((n) => n + 1);
          }}
        >
          Retry
        </button>
      </p>
    ) : (
      <p role="status">Loading parents…</p>
    );
  const partners = (fresh.is_clan_founder ? [] : fresh.families)
    .map((f) => f.partner)
    .filter((p) => p && p.id !== (correctionChild || reviewChild)?.id);
  const second =
    choice === "existing" ? existing : partners.find((p) => p.id === choice);
  const allowed =
    second || (choice === "single" && !reviewChild && !fresh.is_clan_head);
  return (
    <section className="parent-step">
      <p>
        {correctionChild || reviewChild ? (
          <>
            Confirm the parents of{" "}
            <strong>{name(correctionChild || reviewChild)}</strong>.
          </>
        ) : (
          <>
            You are adding a relative of <strong>{name(fresh)}</strong>.
          </>
        )}
      </p>
      {fresh.is_clan_founder && (
        <p>
          Record {name(fresh)} as the parent. The other parent stays unrecorded
          for this generation.
        </p>
      )}
      {!fresh.is_clan_founder && (
        <fieldset>
          <legend>
            {reviewChild
              ? "Who is the other parent?"
              : "Who are the child's parents?"}
          </legend>
          {partners.map((partner) => (
            <label className="parent-option" key={partner.id}>
              <input
                type="radio"
                name="parent-choice"
                checked={choice === partner.id}
                onChange={() => setChoice(partner.id)}
              />
              <span>
                {name(fresh)} and {name(partner)}
              </span>
            </label>
          ))}
          {!fresh.is_clan_head && !fresh.is_clan_founder && (
            <>
              <label className="parent-option">
                <input
                  type="radio"
                  name="parent-choice"
                  checked={choice === "existing"}
                  onChange={() => setChoice("existing")}
                />
                <span>Choose someone already in the tree</span>
              </label>
              {choice === "existing" && (
                <PersonPicker
                  value={existing?.id}
                  onChange={(_, member) => setExisting(member)}
                  exclude={[person.id, (correctionChild || reviewChild)?.id]}
                />
              )}
              {!reviewChild && (
                <label className="parent-option">
                  <input
                    type="radio"
                    name="parent-choice"
                    checked={choice === "single"}
                    onChange={() => setChoice("single")}
                  />
                  <span>{name(fresh)} only. Other parent unknown.</span>
                </label>
              )}
            </>
          )}
        </fieldset>
      )}
      {create && !fresh.is_clan_head && !fresh.is_clan_founder && (
        <button type="button" onClick={create}>
          Add a new person as the other parent
        </button>
      )}
      {allowed && (
        <p className="parent-summary">
          <strong>Parents:</strong> {name(fresh)}
          {second ? " and " + name(second) : ". Other parent unknown."}
        </p>
      )}
      <button
        ref={continueButton}
        type="button"
        className="primary"
        disabled={!allowed}
        onClick={() =>
          confirm({
            first: fresh,
            second,
            fromCouple: choice !== "existing" && !!second,
          })
        }
      >
        {reviewChild || correctionChild
          ? "Confirm and save parents"
          : "Confirm parents and continue"}
      </button>
    </section>
  );
}

function ReviewParentButton({ person, version, open }) {
  const id = person.parents[0].id;
  const [parent, setParent] = useState(null);
  useEffect(() => {
    let active = true;
    api("/persons/" + id)
      .then((result) => {
        if (active) setParent(result);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id, version]);
  return (
    parent?.id === id &&
    parent.families.some((f) => f.partner) && (
      <button onClick={() => open(parent)}>Review other parent</button>
    )
  );
}

function ReviewParent({ person, parent, done, close }) {
  return (
    <MovePerson
      person={person}
      startingParent={parent}
      done={done}
      close={close}
    />
  );
}

function PersonForm({
  close,
  saved,
  focus,
  edit,
  relation,
  person,
  other,
  parentFor,
}) {
  const [values, setValues] = useState(
      edit || {
        first_name: "",
        middle_name: "",
        last_name: "",
        suffix: "",
        birth_date: "",
        gender: "",
        life_status: "Unknown",
        birth_place: "",
        current_location: "",
        notes: "",
      },
    ),
    [mode, setMode] = useState("new"),
    [existing, setExisting] = useState(""),
    [parents, setParents] = useState(null),
    [choosingParents, setChoosingParents] = useState(relation === "child"),
    [newParent, setNewParent] = useState(false),
    [createdParent, setCreatedParent] = useState(null),
    saving = useRef(false),
    [error, setError] = useState(""),
    [duplicates, setDuplicates] = useState([]),
    [duplicateRole, setDuplicateRole] = useState(""),
    duplicateOverrides = useRef({}),
    [busy, setBusy] = useState(false);
  const formHeading = useRef(null);
  useEffect(() => {
    if (relation === "child" && !choosingParents) formHeading.current?.focus();
  }, [relation, choosingParents]);
  async function submit(allow = false) {
    setError("");
    if (saving.current || (relation === "child" && !parents)) return;
    if (allow) duplicateOverrides.current[duplicateRole || "child"] = true;
    saving.current = true;
    setBusy(true);
    try {
      if (parentFor) {
        saved({ ...values, draft: true });
        return;
      }
      const otherParent = parents?.second?.id;
      const newParentDraft = parents?.second?.draft
        ? {
            ...parents.second,
            allow_duplicate: !!duplicateOverrides.current.other_parent,
          }
        : null;
      if (relation === "child") {
        const fresh = await api("/persons/" + person.id);
        if (otherParent) await api("/persons/" + otherParent);
        if (
          parents.fromCouple &&
          !fresh.families.some((f) => f.partner?.id === otherParent)
        ) {
          setChoosingParents(true);
          throw Error("That couple changed. Please confirm the parents again.");
        }
      }
      if (mode === "existing") {
        if (!existing) throw Error("Select a family member.");
        if (relation === "spouse")
          await api("/unions", {
            method: "POST",
            body: JSON.stringify({
              person1_id: person.id,
              person2_id: existing,
            }),
          });
        else
          await api("/relationships/parent-child", {
            method: "POST",
            body: JSON.stringify({
              parent_id: relation === "parent" ? existing : person.id,
              child_id: relation === "parent" ? person.id : existing,
              ...(relation === "child" ? { confirmed_parents: true } : {}),
              ...(newParentDraft ? { new_other_parent: newParentDraft } : {}),
              ...(relation === "child" && otherParent
                ? { other_parent_id: otherParent }
                : {}),
            }),
          });
        saved({ id: person.id });
      } else {
        const result = await api(edit ? "/persons/" + edit.id : "/persons", {
          method: edit ? "PUT" : "POST",
          body: JSON.stringify({
            ...values,
            allow_duplicate: !!duplicateOverrides.current.child,
            ...(relation
              ? {
                  relation: {
                    type: relation,
                    person_id: person.id,
                    ...(newParentDraft
                      ? { new_other_parent: newParentDraft }
                      : {}),
                    ...(relation === "child" && otherParent
                      ? { other_parent_id: otherParent }
                      : {}),
                  },
                }
              : {}),
          }),
        });
        saved(result);
      }
    } catch (e) {
      setError(e.message);
      setDuplicates(e.duplicates || []);
      setDuplicateRole(e.duplicate_role || "");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const title = edit
    ? "Edit family member"
    : relation === "child"
      ? "Add a child"
      : relation === "parent"
        ? "Add a parent"
        : relation === "spouse"
          ? "Add a spouse / partner"
          : "Add a family member";
  const parentNames = parents?.second
    ? name(parents.first) + " and " + name(parents.second)
    : name(person);
  const childName = [
    values.first_name,
    values.middle_name,
    values.last_name,
    values.suffix,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  const [existingPerson, setExistingPerson] = useState(null);
  return (
    <Modal
      title={parentFor ? "Add the other parent" : title}
      close={() => {
        if (!saving.current) close();
      }}
    >
      {relation === "child" && choosingParents ? (
        <ParentChoice
          person={person}
          preferred={parents ? parents.second?.id || "single" : other}
          previous={parents?.fromCouple ? null : parents?.second}
          createdParent={createdParent}
          create={() => setNewParent(true)}
          confirm={(choice) => {
            if (parents?.second !== choice.second)
              duplicateOverrides.current.other_parent = false;
            setParents(choice);
            setCreatedParent(null);
            setChoosingParents(false);
            setError("");
          }}
        />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <p className="form-intro" ref={formHeading} tabIndex={-1}>
            {relation ? (
              <>
                You are adding a relative of <strong>{name(person)}</strong>.
              </>
            ) : (
              "Add what you know. Names and birth date can be left blank and completed later. Gender is required."
            )}
          </p>
          {relation === "spouse" && (
            <p className="field-help">
              Adding a partner does not make them the parent of any existing
              children.
            </p>
          )}
          {parentFor && (
            <p className="field-help">
              Enter this person’s details, then confirm them as the other parent
              of the child you are adding with {name(parentFor)}.
            </p>
          )}
          <p className="field-help">
            Only gender is required. Leave any name or birthday you don’t know
            blank.
          </p>
          {relation && (
            <div className="segmented">
              <button
                type="button"
                className={mode === "new" ? "chosen" : ""}
                onClick={() => setMode("new")}
              >
                <Plus size={15} />
                Add someone new
              </button>
              <button
                type="button"
                className={mode === "existing" ? "chosen" : ""}
                onClick={() => setMode("existing")}
              >
                <LinkIcon size={15} />
                Already in the tree
              </button>
            </div>
          )}
          {relation === "child" && (
            <div className="parent-choice">
              <strong>Parents: {parentNames}</strong>
              {!parents?.second && <p>Other parent unknown</p>}
              <button
                type="button"
                disabled={busy}
                onClick={() => setChoosingParents(true)}
              >
                Change parents
              </button>
            </div>
          )}
          {mode === "existing" ? (
            <PersonPicker
              value={existing}
              onChange={(id, member) => {
                setExisting(id);
                setExistingPerson(member);
              }}
              exclude={[
                person.id,
                ...(parents?.second ? [parents.second.id] : []),
              ]}
            />
          ) : (
            <>
              <div className="form-grid">
                {[
                  ["first_name", "First name"],
                  ["last_name", "Last name"],
                ].map(([key, label, required]) => (
                  <label key={key}>
                    {label}
                    {required && <span> *</span>}
                    <input
                      required={required}
                      maxLength={key === "suffix" ? 30 : 100}
                      value={values[key] || ""}
                      onChange={(e) =>
                        setValues({ ...values, [key]: e.target.value })
                      }
                    />
                  </label>
                ))}
                <label>
                  Birth date <span className="optional">optional</span>
                  <input
                    type="date"
                    min="0001-01-01"
                    max={new Date().toISOString().slice(0, 10)}
                    value={values.birth_date?.slice(0, 10) || ""}
                    onChange={(e) =>
                      setValues({ ...values, birth_date: e.target.value })
                    }
                  />
                </label>
                <label>
                  Gender <span>*</span>
                  <select
                    required
                    value={values.gender}
                    onChange={(e) =>
                      setValues({ ...values, gender: e.target.value })
                    }
                  >
                    <option value="" disabled>
                      Select gender
                    </option>
                    {["Male", "Female", "Other", "Unknown"].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Living status
                  <select
                    aria-label="Living status"
                    value={values.life_status || "Unknown"}
                    onChange={(e) =>
                      setValues({ ...values, life_status: e.target.value })
                    }
                  >
                    <option value="Unknown">Unknown / Not confirmed</option>
                    <option value="Living">Living</option>
                    <option value="Deceased">Deceased</option>
                  </select>
                </label>
              </div>
              <details
                className="optional-details"
                open={
                  (edit &&
                    (!!values.notes ||
                      !!values.middle_name ||
                      !!values.suffix ||
                      !!values.birth_place ||
                      !!values.current_location)) ||
                  undefined
                }
              >
                <summary>
                  More details <span>optional</span>
                </summary>
                <div className="form-grid">
                  {[
                    ["middle_name", "Middle name"],
                    ["suffix", "Suffix (for example, Jr.)"],
                  ].map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <input
                        maxLength={key === "suffix" ? 30 : 100}
                        value={values[key] || ""}
                        onChange={(e) =>
                          setValues({ ...values, [key]: e.target.value })
                        }
                      />
                    </label>
                  ))}
                  <label>
                    Birth place
                    <input
                      maxLength={200}
                      value={values.birth_place || ""}
                      onChange={(e) =>
                        setValues({ ...values, birth_place: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Current location
                    <input
                      maxLength={200}
                      value={values.current_location || ""}
                      onChange={(e) =>
                        setValues({
                          ...values,
                          current_location: e.target.value,
                        })
                      }
                    />
                  </label>
                </div>
                <label>
                  Notes <span className="optional">optional</span>
                  <textarea
                    rows={3}
                    maxLength={5000}
                    placeholder="A memory, a story, a little more about them…"
                    value={values.notes || ""}
                    onChange={(e) =>
                      setValues({ ...values, notes: e.target.value })
                    }
                  />
                </label>
              </details>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {duplicates.length > 0 && (
            <div className="duplicates">
              <h3>Possible Existing Family Member</h3>
              {duplicates.map((d) => (
                <div key={d.id}>
                  <strong>{name(d)}</strong>
                  <p>
                    {date(d.birth_date)} · Parents:{" "}
                    {d.parents?.map(name).join(" & ") || "Not recorded"}
                  </p>
                  <button type="button" onClick={() => focus(d.id)}>
                    View Existing Person
                  </button>
                </div>
              ))}
              <button
                type="button"
                disabled={busy}
                onClick={() => submit(true)}
              >
                Continue Anyway
              </button>
            </div>
          )}
          {relation === "child" && (
            <p className="parent-summary">
              Add{" "}
              <strong>
                {mode === "existing"
                  ? existingPerson
                    ? name(existingPerson)
                    : "the selected member"
                  : childName || "this child"}
              </strong>{" "}
              as the child of <strong>{parentNames}</strong>.
            </p>
          )}
          <div className="form-footer">
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button className="primary" disabled={busy}>
              {busy
                ? "Saving…"
                : parentFor
                  ? "Use these details"
                  : edit
                    ? "Save changes"
                    : mode === "existing"
                      ? "Connect member"
                      : "Add family member"}
              <Check size={16} />
            </button>
          </div>
        </form>
      )}
      {choosingParents && error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {newParent && (
        <PersonForm
          parentFor={person}
          close={() => setNewParent(false)}
          focus={focus}
          saved={(result) => {
            setCreatedParent(result);
            setNewParent(false);
          }}
        />
      )}
    </Modal>
  );
}
function DeletePerson({ person, close, done }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <Modal title="Delete this person?" close={busy ? () => {} : close}>
      <div className="delete-summary">
        <Trash2 size={25} />
        <strong>{name(person)}</strong>
      </div>
      <p className="form-intro">
        This permanently removes this person and their family connections. Their
        parents, partners, children, and grandchildren will stay in the tree.
        Children will keep any other recorded parent.
      </p>
      <p className="field-help">
        Wrong family only? Cancel and choose “Change parents / family” to move
        this person without losing their details.
      </p>
      <p className="muted">
        This cannot be undone and will update the tree for everyone.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="form-footer">
        <button autoFocus disabled={busy} onClick={close}>
          Keep person
        </button>
        <button
          className="delete-person"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api("/persons/" + person.id, { method: "DELETE" });
              done();
            } catch (e) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Trash2 size={16} />
          {busy ? "Deleting…" : "Delete person"}
        </button>
      </div>
    </Modal>
  );
}
function MovePerson({ person, startingParent, close, done }) {
  const [current, setCurrent] = useState(person);
  const [first, setFirst] = useState(startingParent || null);
  const [review, setReview] = useState(!!startingParent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  async function confirm({ first, second }) {
    if (saving.current) return;
    setError("");
    saving.current = true;
    setBusy(true);
    try {
      await api("/persons/" + person.id + "/parents", {
        method: "PUT",
        body: JSON.stringify({
          parent_ids: [first.id, ...(second ? [second.id] : [])],
          expected_parent_ids: current.parents.map((parent) => parent.id),
        }),
      });
      done();
    } catch (e) {
      if (e.code === "parents_changed" && Array.isArray(e.parents)) {
        setCurrent({ ...current, parents: e.parents });
        setFirst(null);
        setReview(false);
      }
      setError(e.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      title={startingParent ? "Review other parent" : "Change parents / family"}
      close={() => {
        if (!saving.current) close();
      }}
    >
      <p>
        Changing parents for <strong>{name(person)}</strong>.
      </p>
      <p>
        Current parents:{" "}
        {current.parents.map(name).join(" and ") || "None recorded"}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div aria-busy={busy} inert={busy || undefined}>
        {first ? (
          <>
            <button
              type="button"
              onClick={() => {
                setFirst(null);
                setReview(false);
              }}
            >
              Choose a different first parent
            </button>
            <ParentChoice
              person={first}
              correctionChild={person}
              reviewChild={review ? person : null}
              confirm={confirm}
            />
          </>
        ) : (
          <PersonPicker
            onChange={(_, member) => setFirst(member)}
            exclude={[person.id]}
          />
        )}
      </div>
      {busy && <p role="status">Saving parents…</p>}
    </Modal>
  );
}
function RemoveLink({ id, close, done }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <Modal title="Remove this parent connection?" close={close}>
      <p>
        The family member stays in your tree. Their ancestry and family grouping
        will be recalculated.
      </p>
      {error && <p className="error">{error}</p>}
      <div className="form-footer">
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api("/relationships/" + id, { method: "DELETE" });
              done();
            } catch (e) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Remove connection
        </button>
      </div>
    </Modal>
  );
}
createRoot(document.getElementById("root")).render(<App />);
