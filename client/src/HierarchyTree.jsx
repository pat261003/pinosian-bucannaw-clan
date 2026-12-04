import LifeStatus from "./LifeStatus.jsx";
import { createPortal } from "react-dom";
import React, { useState, useEffect, useRef } from "react";
import {
  ChevronRight,
  ChevronDown,
  Heart,
  Plus,
  Minus,
  Maximize,
} from "lucide-react";
import {
  TransformWrapper,
  TransformComponent,
  useControls,
} from "react-zoom-pan-pinch";
const name = (p) =>
  p?.full_name ||
  [p?.first_name, p?.middle_name, p?.last_name, p?.suffix]
    .filter(Boolean)
    .join(" ") ||
  `Unknown member · ${p?.id?.slice(0, 8)}`;
export default function HierarchyTree({
  root,
  selected,
  ancestors = [],
  location = [],
  routePages = [],
  rosterLocked = false,
  style,
  version,
  api,
  focus,
  addChild,
  addBatch,
}) {
  if (!root)
    return <p className="field-help">No clan heads have been recorded.</p>;
  const props = {
    person: root,
    selected,
    ancestors,
    location,
    routePages,
    rosterLocked,
    version,
    api,
    focus,
    addChild,
    addBatch,
    depth: 0,
    path: [],
    outline: style === "outline",
  };
  return (
    <section
      className={
        "hierarchy-view" + (style === "outline" ? "" : " hierarchy-visual")
      }
    >
      {style === "outline" ? (
        <>
          <p className="hierarchy-help">
            Open the arrows to see children, then their children. Select a name
            to view or edit that person.
          </p>
          <div className="outline-scroll">
            <HierarchyPerson key={root.id} {...props} />
          </div>
        </>
      ) : (
        <TransformWrapper
          initialScale={0.75}
          minScale={0.15}
          maxScale={2}
          limitToBounds={false}
          centerOnInit={false}
          initialPositionX={8}
          initialPositionY={12}
          doubleClick={{ disabled: true }}
          panning={{ excluded: ["button"] }}
        >
          <div className="visual-tree-bar">
            <div className="visual-tree-title">
              <strong>
                {root.is_clan_head ? "Pinosian and Bucannaw" : name(root)}
              </strong>
              <span>
                {root.is_clan_head ? "Founding family" : "Family branch"}
              </span>
            </div>
            <HierarchyControls />
          </div>
          <TransformComponent
            wrapperClass="canvas hierarchy-canvas"
            contentClass="canvas-content hierarchy-content"
          >
            <HierarchyPerson key={root.id} {...props} />
          </TransformComponent>
          <div className="visual-tree-footer">
            <span>
              <i aria-hidden="true" /> Parent and child
            </span>
            <span>
              <Heart size={14} aria-hidden="true" /> Partners
            </span>
            <small>Drag to move · Pinch or use + and − to zoom</small>
          </div>
        </TransformWrapper>
      )}
    </section>
  );
}
function HierarchyControls() {
  const { zoomIn, zoomOut, resetTransform } = useControls();
  return (
    <div
      className="hierarchy-zoom"
      role="group"
      aria-label="Tree zoom controls"
    >
      <button aria-label="Zoom in" onClick={() => zoomIn(0.5, 0)}>
        <Plus size={18} />
      </button>
      <button aria-label="Zoom out" onClick={() => zoomOut(0.5, 0)}>
        <Minus size={18} />
      </button>
      <button aria-label="Center tree" onClick={() => resetTransform(0)}>
        <Maximize size={18} />
      </button>
    </div>
  );
}
function PersonButton({ person, focus, selected, outline }) {
  return (
    <button
      data-founder={person.is_clan_head || person.is_clan_founder || undefined}
      className={
        (outline ? "outline-name" : "tree-node") +
        (person.id === selected ? " current" : "")
      }
      onClick={() => focus(person.id)}
      aria-label={"View " + name(person)}
      aria-description={
        person.life_status && person.life_status !== "Unknown"
          ? person.life_status
          : "Status unknown"
      }
    >
      <strong>
        {name(person)
          .split(/(?=\()/)
          .map((part, i) => (
            <React.Fragment key={i}>
              {i > 0 && <wbr />}
              {part}
            </React.Fragment>
          ))}
      </strong>
      <LifeStatus status={person.life_status} />
      {!outline && (
        <span>
          {person.birth_date?.slice(0, 4) || "Birth date unknown"} ·{" "}
          {person.gender}
        </span>
      )}
    </button>
  );
}
function HierarchyPerson(props) {
  const {
    person,
    selected,
    ancestors,
    version,
    api,
    focus,
    depth,
    path,
    outline,
  } = props;
  const [open, setOpen] = useState(depth < (outline ? 1 : 2)),
    [detail, setDetail] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    if (
      ancestors.includes(person.id) ||
      props.location.includes(person.id) ||
      selected === person.id
    )
      setOpen(true);
  }, [selected, ancestors.join(","), props.location.join(",")]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    api("/persons/" + person.id)
      .then((p) => {
        if (active) {
          setDetail(p);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [open, person.id, version]);
  if (path.includes(person.id)) return null;
  const headPartner =
    depth === 0 && person.is_clan_head
      ? detail?.families.find((f) => f.partner)?.partner
      : null;
  return (
    <div
      className={outline ? "outline-person" : "generation-person"}
      data-person-id={person.id}
      data-generation={depth + 1}
    >
      <div className="hierarchy-person-heading">
        <button
          className="branch-toggle"
          aria-expanded={open}
          aria-label={
            (open ? "Collapse" : "Expand") + " family of " + name(person)
          }
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
        </button>
        <div className="hierarchy-person-label">
          {!outline && (
            <span className="generation-label">
              {depth === 0 && person.is_clan_head
                ? "Clan heads"
                : "Generation " + (person.generation || depth + 1)}
            </span>
          )}
          <div className="hierarchy-person-pair">
            <PersonButton
              person={detail || person}
              {...{ focus, selected, outline }}
            />
            {headPartner && (
              <>
                <span className="couple-join" aria-hidden="true">
                  <Heart size={15} />
                </span>
                <PersonButton
                  person={headPartner}
                  {...{ focus, selected, outline }}
                />
              </>
            )}
          </div>
        </div>
      </div>
      {open && (
        <div className="hierarchy-branches">
          {error ? (
            <p role="alert" className="error">
              {error}
              <button
                onClick={() => {
                  setOpen(false);
                  setTimeout(() => setOpen(true), 0);
                }}
              >
                Retry
              </button>
            </p>
          ) : !detail ? (
            <p className="muted">Loading family…</p>
          ) : detail.families.length ? (
            detail.families.map((f) => (
              <HierarchyFamily
                key={f.id || "single"}
                {...props}
                detail={detail}
                family={f}
                path={[...path, person.id]}
              />
            ))
          ) : (
            <p className="hierarchy-empty">No children or partners recorded.</p>
          )}
        </div>
      )}
    </div>
  );
}
function HierarchyFamily(props) {
  const { person, detail, family, api, version, depth, outline } = props;
  const locatedOffset = props.routePages.find(
    (step) => step.parent === person.id && step.union === family.id,
  )?.offset;
  const [result, setResult] = useState(null),
    [offset, setOffset] = useState(locatedOffset ?? 0),
    [ordering, setOrdering] = useState(null),
    [saving, setSaving] = useState(false),
    [refresh, setRefresh] = useState(0),
    [error, setError] = useState("");
  useEffect(() => {
    if (locatedOffset !== undefined) setOffset(locatedOffset);
  }, [props.selected, locatedOffset]);
  useEffect(() => {
    let active = true;
    api(
      `/persons/${person.id}/children?union=${family.id || "single"}&offset=${offset}&limit=12`,
    )
      .then((r) => {
        if (active) {
          if (offset && offset >= r.total) {
            setOffset(Math.max(0, Math.floor((r.total - 1) / 12) * 12));
            return;
          }
          setResult(r);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [person.id, family.id, version, offset, refresh]);
  return (
    <div className="hierarchy-family" data-union={family.id || "single"}>
      <div className="family-group-label">
        {depth === 0 && person.is_clan_head ? (
          "Children of both clan heads"
        ) : family.partner ? (
          <div className="family-couple" aria-label="Parents">
            <PersonButton
              person={detail}
              {...{ focus: props.focus, selected: props.selected, outline }}
            />
            <span className="couple-join" aria-hidden="true">
              <Heart size={15} />
            </span>
            <PersonButton
              person={family.partner}
              {...{ focus: props.focus, selected: props.selected, outline }}
            />
          </div>
        ) : (
          <>Children of {name(detail)} — other parent unknown</>
        )}
        <small>
          {family.child_count} {family.child_count === 1 ? "child" : "children"}
        </small>
      </div>
      {props.addChild && !(props.rosterLocked && person.is_clan_head) && (
        <button
          className="family-add-child"
          onClick={() => props.addChild(detail, family.partner?.id || "single")}
        >
          {family.partner
            ? "Add child to this couple"
            : person.is_clan_founder
              ? "Add a child of " + name(person)
              : "Add child"}
        </button>
      )}
      {props.addBatch && !!detail.visible_clan_ids?.length && (
        <button
          className="family-add-child"
          onClick={() =>
            props.addBatch(detail, family.partner, !family.partner)
          }
        >
          Enter several children
        </button>
      )}
      {family.child_count > 1 &&
        !(props.rosterLocked && person.is_clan_head) && (
          <button
            className="arrange-button"
            onClick={async () => {
              try {
                const first = await api(
                  `/persons/${person.id}/children?union=${family.id || "single"}&limit=100`,
                );
                if (first.total > 500)
                  throw new Error(
                    "This family is too large to arrange in one list.",
                  );
                const rows = [...first.items];
                for (let n = 100; n < first.total; n += 100)
                  rows.push(
                    ...(
                      await api(
                        `/persons/${person.id}/children?union=${family.id || "single"}&limit=100&offset=${n}`,
                      )
                    ).items,
                  );
                setOrdering(rows);
                setError("");
              } catch (e) {
                setError(e.message);
              }
            }}
          >
            Arrange children
          </button>
        )}
      {ordering && (
        <OrderDialog
          close={() => {
            if (!saving) {
              setOrdering(null);
              setError("");
            }
          }}
        >
          <strong>Oldest child first</strong>
          <p>
            Use the arrows when you know the birth order, even without
            birthdays. Your saved order takes priority; new children appear
            after it.
          </p>
          <ol>
            {ordering.map((child, i) => (
              <li key={child.id}>
                <span>{name(child)}</span>
                <button
                  disabled={saving || i === 0}
                  aria-label={`Move ${name(child)} earlier`}
                  onClick={() =>
                    setOrdering((rows) => {
                      const next = [...rows];
                      [next[i - 1], next[i]] = [next[i], next[i - 1]];
                      return next;
                    })
                  }
                >
                  ↑
                </button>
                <button
                  disabled={saving || i === ordering.length - 1}
                  aria-label={`Move ${name(child)} later`}
                  onClick={() =>
                    setOrdering((rows) => {
                      const next = [...rows];
                      [next[i + 1], next[i]] = [next[i], next[i + 1]];
                      return next;
                    })
                  }
                >
                  ↓
                </button>
              </li>
            ))}
          </ol>
          <p>
            Automatic order: known birthdays, oldest first; then unknown
            birthdays in entry order. Equal birthdays use entry order.
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="order-actions">
            {[false, true].map((automatic) => (
              <button
                key={String(automatic)}
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  setError("");
                  try {
                    await api(`/persons/${person.id}/child-order`, {
                      method: "PUT",
                      body: JSON.stringify({
                        union_id: family.id,
                        child_ids: ordering.map((c) => c.id),
                        automatic,
                      }),
                    });
                    setOrdering(null);
                    setOffset(0);
                    setRefresh((n) => n + 1);
                  } catch (e) {
                    setError(e.message);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                {automatic ? "Use automatic order" : "Save birth order"}
              </button>
            ))}
            <button
              disabled={saving}
              onClick={() => {
                setOrdering(null);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
        </OrderDialog>
      )}
      {error && !ordering ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : result ? (
        <>
          <div className={outline ? "outline-children" : "generation-children"}>
            {result.items.map((child) => (
              <HierarchyPerson
                key={child.id}
                {...props}
                person={child}
                depth={depth + 1}
              />
            ))}
          </div>
          {!result.total && (
            <p className="hierarchy-empty">No children recorded.</p>
          )}
          {result.total > 12 && (
            <div className="pager">
              <button
                disabled={!offset}
                onClick={() => setOffset(Math.max(0, offset - 12))}
              >
                Previous children
              </button>
              <span>
                {offset + 1}–{Math.min(offset + 12, result.total)} of{" "}
                {result.total}
              </span>
              <button
                disabled={offset + 12 >= result.total}
                onClick={() => setOffset(offset + 12)}
              >
                More children
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="muted">Loading children…</p>
      )}
    </div>
  );
}

function OrderDialog({ children, close }) {
  const ref = useRef();
  useEffect(() => {
    const previous = document.activeElement;
    ref.current.showModal();
    return () => previous?.focus();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className="child-order-modal"
      aria-label="Arrange children"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <section className="child-order-editor">{children}</section>
    </dialog>,
    document.body,
  );
}
