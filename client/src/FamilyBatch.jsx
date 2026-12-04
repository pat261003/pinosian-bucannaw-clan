import React, { useEffect, useRef, useState } from "react";

const lines = (text) =>
  text
    .split(/\r?\n|\r/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter(Boolean);
const fullName = (person) =>
  person?.full_name ||
  [person?.first_name, person?.middle_name, person?.last_name, person?.suffix]
    .filter(Boolean)
    .join(" ");
const comparison = (name) =>
  name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
const title = (kind, i) =>
  kind === "parents" ? "Parent " + (i + 1) : "Child " + (i + 1);

function ChildDetailsFields({ details = {}, change }) {
  return (
    <>
      <div className="batch-fields">
        <label>
          Gender (required)
          <select
            aria-label="Gender (required)"
            required
            value={details.gender || ""}
            onChange={(event) => change("gender", event.target.value)}
          >
            <option value="">Choose gender</option>
            {["Male", "Female", "Other", "Unknown"].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Birth date (optional)
          <input
            type="date"
            min="0001-01-01"
            max={new Date().toISOString().slice(0, 10)}
            value={details.birth_date || ""}
            onChange={(event) => change("birth_date", event.target.value)}
          />
        </label>
        <label>
          Living status
          <select
            aria-label="Living status"
            value={details.life_status || "Unknown"}
            onChange={(event) => change("life_status", event.target.value)}
          >
            {["Unknown", "Living", "Deceased"].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      <details>
        <summary>Birthplace, current location, and notes (optional)</summary>
        <div className="batch-fields">
          <label>
            Birthplace
            <input
              maxLength={200}
              value={details.birth_place || ""}
              onChange={(event) => change("birth_place", event.target.value)}
            />
          </label>
          <label>
            Current location
            <input
              maxLength={200}
              value={details.current_location || ""}
              onChange={(event) =>
                change("current_location", event.target.value)
              }
            />
          </label>
        </div>
        <label>
          Notes
          <textarea
            rows={3}
            maxLength={5000}
            value={details.notes || ""}
            onChange={(event) => change("notes", event.target.value)}
          />
        </label>
      </details>
    </>
  );
}

function fields(text) {
  const [first_name, ...rest] = text.split(" ");
  return { first_name, middle_name: "", last_name: rest.join(" "), suffix: "" };
}

function formatMatch(person) {
  return [
    person.full_name,
    person.birth_date?.slice(0, 10),
    person.parents?.length && "Parents: " + person.parents.join(" and "),
    person.clans?.join(" / "),
  ]
    .filter(Boolean)
    .join(" · ");
}

function NameFields({ person, change }) {
  return (
    <>
      {" "}
      <div className="batch-fields">
        <label>
          Given name
          <input
            value={person.first_name}
            maxLength={100}
            onChange={(e) => change("first_name", e.target.value)}
          />
        </label>
        <label>
          Last name
          <input
            value={person.last_name}
            maxLength={100}
            onChange={(e) => change("last_name", e.target.value)}
          />
        </label>
      </div>
      <details>
        <summary>Middle name or suffix</summary>
        <div className="batch-fields">
          <label>
            Middle name
            <input
              value={person.middle_name}
              maxLength={100}
              onChange={(e) => change("middle_name", e.target.value)}
            />
          </label>
          <label>
            Suffix
            <input
              value={person.suffix}
              maxLength={30}
              onChange={(e) => change("suffix", e.target.value)}
            />
          </label>
        </div>
      </details>
    </>
  );
}

function DuplicateChildRow({ row, label, matches, change, remove }) {
  const selected = matches.find((person) => person.id === row.choice);
  return (
    <fieldset className="batch-row duplicate-child">
      <legend>
        {label} · {fullName(row.person)}
      </legend>
      <p role="status">
        <strong>Already added.</strong> A child with this name is already
        recorded under these parents.
      </p>
      {matches.length > 1 && (
        <label>
          Which child should be updated?
          <select
            value={selected?.id || ""}
            onChange={(e) =>
              change({
                ...row,
                choice: e.target.value,
                update: false,
                nextName: null,
              })
            }
          >
            <option value="">Choose the existing child</option>
            {matches.map((person) => (
              <option key={person.id} value={person.id}>
                {formatMatch(person)}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="button" onClick={remove}>
        Remove {label.toLowerCase()} from this batch
      </button>
      {!row.update && (
        <button
          type="button"
          disabled={matches.length > 1 && !selected}
          onClick={() => {
            const match = selected || matches[0];
            change({
              ...row,
              choice: match.id,
              update: true,
              nextName: row.nextName || match.name_fields,
            });
          }}
        >
          Update existing name
        </button>
      )}
      {row.update && selected && (
        <>
          <p>
            Only the name will change. This child’s family links and other
            details stay as recorded.
          </p>
          <NameFields
            person={row.nextName}
            change={(key, value) =>
              change({ ...row, nextName: { ...row.nextName, [key]: value } })
            }
          />
        </>
      )}
    </fieldset>
  );
}

function ReviewRow({ row, label, change, remove, locked }) {
  const updatingName = (key, value) =>
    change({
      ...row,
      person: { ...row.person, [key]: value },
      distinct: false,
      checked: false,
    });
  return (
    <fieldset className="batch-row">
      <legend>
        {label} · {fullName(row.person)}
      </legend>
      {locked && (
        <p>
          {row.matches.find((person) => person.id === row.choice)?.full_name}
        </p>
      )}
      {!locked && row.matches.length > 0 && (
        <label>
          Which person is this?
          <select
            value={row.choice}
            onChange={(e) =>
              change({ ...row, choice: e.target.value, distinct: false })
            }
          >
            <option value="">Choose a record or add someone new</option>
            {row.matches.map((person) => (
              <option key={person.id} value={person.id}>
                {formatMatch(person)}
              </option>
            ))}
            <option value="new">This is a different person</option>
          </select>
        </label>
      )}
      {row.choice === "new" && (
        <>
          {row.matches.length > 0 && (
            <label className="batch-checkbox">
              <input
                type="checkbox"
                checked={row.distinct}
                onChange={(e) => change({ ...row, distinct: e.target.checked })}
              />
              I confirm this is a different person with the same name
            </label>
          )}
          <NameFields person={row.person} change={updatingName} />
        </>
      )}
      {remove && (
        <button type="button" onClick={remove}>
          Remove {label.toLowerCase()} from this batch
        </button>
      )}
    </fieldset>
  );
}

export default function FamilyBatch({
  Modal,
  MovePerson,
  api,
  person,
  partner,
  single,
  close,
  onSaved,
  viewGroup,
}) {
  const [starter, setStarter] = useState(person);
  const [prefill, setPrefill] = useState([person, partner].filter(Boolean));
  const [parentText, setParentText] = useState(() =>
    [person, partner].filter(Boolean).map(fullName).join("\n"),
  );
  const [childText, setChildText] = useState("");
  const [unknown, setUnknown] = useState(single || person.is_clan_founder);
  const [review, setReview] = useState(null);
  const [childIndex, setChildIndex] = useState(null);
  const [result, setResult] = useState(null);
  const [previousFamilies, setPreviousFamilies] = useState([]);
  const [savedParentIds, setSavedParentIds] = useState(() => new Set());
  const [nextChildId, setNextChildId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [correcting, setCorrecting] = useState(null);
  const pending = useRef(false);
  const heading = useRef(null);
  const step = result
    ? "done"
    : childIndex !== null
      ? "child-" + childIndex
      : review
        ? "review"
        : "entry";
  useEffect(() => {
    heading.current?.focus();
  }, [step, result]);
  const locked = starter.is_clan_founder;
  const detected = lines(childText).length;
  const closeForm = () => {
    if (!pending.current) close(result);
  };
  async function checkNames(draft) {
    if (pending.current) return;
    setError("");
    pending.current = true;
    setBusy(true);
    try {
      const parents = draft
        ? draft.parents
        : lines(parentText).map((text) => ({ person: fields(text), text }));
      const children = draft
        ? draft.children
        : lines(childText).map((text) => ({ person: fields(text), text }));
      if (parents.length !== (locked || unknown ? 1 : 2))
        throw Error(
          locked || unknown
            ? "Enter one parent on one line."
            : "Enter two parents, one per line, or choose Other parent unrecorded.",
        );
      if (children.length < 1 || children.length > 30)
        throw Error("Enter 1 to 30 children, one child per line.");
      const names = [...parents, ...children].map((row) =>
        (row.text || fullName(row.person)).trim(),
      );
      if (names.some((text) => !text || text.length > 333))
        throw Error("Each line needs a name of up to 333 characters.");
      const [matches, confirmedChildren] = await Promise.all([
        api("/family-batches/matches", {
          method: "POST",
          body: JSON.stringify({ names }),
        }),
        Promise.all(
          children.map((row) =>
            row.update ? api("/persons/" + row.choice) : null,
          ),
        ),
      ]);
      const seen = new Map();
      names.forEach((text) =>
        seen.set(comparison(text), (seen.get(comparison(text)) || 0) + 1),
      );
      const checked = (row, index, isParent) => {
        const typed = names[index];
        const options = isParent && locked ? [starter] : [...matches[index]];
        const confirmed =
          !isParent && confirmedChildren[index - parents.length];
        if (confirmed && !options.some((p) => p.id === confirmed.id)) {
          const { first_name, middle_name, last_name, suffix } = confirmed;
          options.push({
            ...confirmed,
            parents: confirmed.parents.map(fullName),
            parent_ids: confirmed.parents.map((p) => p.id),
            name_fields: { first_name, middle_name, last_name, suffix },
          });
        }
        const fixed = isParent
          ? prefill.find((p) => comparison(fullName(p)) === comparison(typed))
          : null;
        if (fixed && !options.some((p) => p.id === fixed.id))
          options.unshift(fixed);
        const repeated = seen.get(comparison(typed)) > 1;
        const savedChoice = options.find((p) => p.id === row.choice)?.id;
        return {
          person: row.person,
          matches: options,
          repeated,
          checked: true,
          choice: savedChoice || fixed?.id || (options.length > 0 ? "" : "new"),
          distinct: false,
          update: false,
          nextName: row.nextName || null,
          details: row.details,
        };
      };
      setReview({
        parents: parents.map((row, i) => checked(row, i, true)),
        children: children.map((row, i) =>
          checked(row, parents.length + i, false),
        ),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const change = (kind, index, row) =>
    setReview((current) => ({
      ...current,
      [kind]: current[kind].map((old, i) => (i === index ? row : old)),
      ...(kind === "parents"
        ? {
            children: current.children.map((child) =>
              child.update
                ? { ...child, update: false, nextName: null }
                : child,
            ),
          }
        : {}),
    }));
  const labelOf = (row) =>
    row.matches.find((p) => p.id === row.choice)?.full_name ||
    fullName(row.person);
  const chosenParents =
    review?.parents
      .map((row) => row.choice)
      .filter((id) => id && id !== "new") || [];
  function siblingMatches(row) {
    if (
      !review ||
      chosenParents.length !== review.parents.length ||
      new Set(chosenParents).size !== chosenParents.length
    )
      return [];
    return row.matches.filter(
      (p) =>
        p.parent_ids?.length === chosenParents.length &&
        p.parent_ids.every((id) => chosenParents.includes(id)),
    );
  }
  const conflictingChild = (row) => {
    if (siblingMatches(row).length) return null;
    const match = row.matches.find((person) => person.id === row.choice);
    return match?.parent_ids?.some((id) => !chosenParents.includes(id))
      ? match
      : null;
  };
  const ready =
    review &&
    review.children.length > 0 &&
    !review.children.some(conflictingChild) &&
    review.children.every((row) => {
      const siblings = siblingMatches(row);
      return siblings.length
        ? row.update &&
            siblings.some((person) => person.id === row.choice) &&
            !!fullName(row.nextName).trim()
        : !row.update;
    }) &&
    [...review.parents, ...review.children].every(
      (row) =>
        row.checked &&
        row.choice &&
        (row.choice !== "new" ||
          (!row.matches.length && !row.repeated) ||
          row.distinct),
    );
  const child = childIndex === null ? null : review?.children[childIndex];
  const lastChild = review && childIndex === review.children.length - 1;
  const recordedChild = child?.matches.find(
    (person) => person.id === child.choice,
  );
  function stepTo(index) {
    setError("");
    setChildIndex(index);
  }
  async function save() {
    if (!ready || pending.current) return;
    const missing = review.children.findIndex(
      (row) => row.choice === "new" && !row.details?.gender,
    );
    if (missing !== -1) {
      setChildIndex(missing);
      setError(
        "Choose a gender for this child. Choose Unknown if you’re unsure.",
      );
      return;
    }
    const rows = (group, includeDetails = false) =>
      group.map((row) =>
        row.update
          ? {
              action: "update_name",
              id: row.choice,
              person: row.nextName,
              expected_name: row.matches.find(
                (person) => person.id === row.choice,
              ).name_fields,
            }
          : row.choice === "new"
            ? {
                action: "new",
                person: includeDetails
                  ? { ...row.person, ...row.details }
                  : row.person,
                confirmed_distinct: row.distinct,
              }
            : { action: "existing", id: row.choice },
      );
    const hasAnchor = review.parents.some((row) =>
      row.matches.some(
        (p) => p.id === row.choice && p.visible_clan_ids?.length,
      ),
    );
    if (!hasAnchor) {
      setError("Choose at least one parent already connected to a clan.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await api("/family-batches", {
        method: "POST",
        body: JSON.stringify({
          parents: rows(review.parents),
          children: rows(review.children, true),
        }),
      });
      setSavedParentIds(
        (ids) => new Set([...ids, ...saved.parents.map((parent) => parent.id)]),
      );
      setResult(saved);
      setChildIndex(null);
      setNextChildId(saved.children?.length === 1 ? saved.children[0].id : "");
      onSaved(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function correct(match) {
    setError("");
    try {
      setCorrecting(await api("/persons/" + match.id));
    } catch (e) {
      setError(e.message);
    }
  }
  function startWithParent(parent) {
    setStarter(parent);
    setPrefill([parent]);
    setParentText(fullName(parent));
    setChildText("");
    setUnknown(false);
    setReview(null);
    setChildIndex(null);
    setResult(null);
    setNextChildId("");
    setError("");
  }
  function continueWithChild() {
    const child = result.children.find((person) => person.id === nextChildId);
    if (!child) return;
    setPreviousFamilies((families) => [...families, result]);
    startWithParent(child);
  }
  function backToSiblingList() {
    const family = previousFamilies.at(-1);
    if (!family) return;
    setPreviousFamilies((families) => families.slice(0, -1));
    setResult(family);
    setNextChildId("");
    setError("");
  }
  function back() {
    setParentText(review.parents.map(labelOf).join("\n"));
    setChildText(review.children.map(labelOf).join("\n"));
    setReview(null);
    setError("");
  }
  return (
    <Modal title="Enter several children" close={closeForm}>
      <div className="family-batch">
        {result ? (
          <>
            <h3 ref={heading} tabIndex={-1}>
              Family saved
            </h3>
            <p role="status">
              Saved for{" "}
              <strong>{result.parents.map(fullName).join(" and ")}</strong>
              {result.parents.length === 1 && " (other parent unrecorded)"}.
            </p>
            <p>
              {result.added} added · {result.linked} linked · {result.already}{" "}
              already recorded
              {result.updated > 0 &&
                " · " +
                  result.updated +
                  " name" +
                  (result.updated === 1 ? "" : "s") +
                  " updated"}
            </p>
            <button className="primary" onClick={() => viewGroup(result)}>
              View family group
            </button>
            {previousFamilies.length > 0 && (
              <button type="button" onClick={backToSiblingList}>
                Back to sibling list
              </button>
            )}
            {result.children?.length > 0 && (
              <>
                <h3>Continue to the next generation</h3>
                <p>
                  Choose a child from this batch to enter their partner and
                  children. “Family saved” marks a child whose family you saved
                  during this entry session.
                </p>
                <label>
                  Child to continue with
                  <select
                    value={nextChildId}
                    onChange={(event) => setNextChildId(event.target.value)}
                  >
                    <option value="">Choose a child</option>
                    {result.children.map((child, index) => (
                      <option key={child.id} value={child.id}>
                        {index + 1}. {fullName(child)}
                        {savedParentIds.has(child.id) && " · Family saved"}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={!nextChildId}
                  onClick={continueWithChild}
                >
                  Continue with this child
                </button>
              </>
            )}
            {!result.parents.some((parent) => parent.is_clan_founder) && (
              <>
                <h3>Add children with another partner</h3>
                {result.parents.map((parent) => (
                  <button
                    type="button"
                    key={parent.id}
                    onClick={() => startWithParent(parent)}
                  >
                    Keep {fullName(parent)} as a parent
                  </button>
                ))}
              </>
            )}
          </>
        ) : child ? (
          <form
            key={childIndex}
            onSubmit={(event) => {
              event.preventDefault();
              if (busy) return;
              if (lastChild) save();
              else stepTo(childIndex + 1);
            }}
          >
            <h3 ref={heading} tabIndex={-1}>
              Child {childIndex + 1} of {review.children.length} ·{" "}
              {child.update ? fullName(child.nextName) : labelOf(child)}
            </h3>
            {child.choice === "new" ? (
              <>
                <p>
                  Enter what you know. Choose Unknown for gender if you’re
                  unsure.
                </p>
                <ChildDetailsFields
                  details={child.details}
                  change={(field, value) => {
                    change("children", childIndex, {
                      ...child,
                      details: { ...child.details, [field]: value },
                    });
                  }}
                />
              </>
            ) : (
              <>
                <p>
                  {child.update
                    ? "The name correction will be saved. This child’s other details stay as recorded."
                    : "This child’s existing record will be used. Their details stay as recorded."}
                </p>
                <p>
                  Gender: {recordedChild?.gender || "Unknown"} · Living status:{" "}
                  {recordedChild?.life_status || "Unknown"}
                  {recordedChild?.birth_date &&
                    " · Born: " + recordedChild.birth_date.slice(0, 10)}
                </p>
              </>
            )}
            {lastChild && (
              <p>
                Save all {review.children.length}{" "}
                {review.children.length === 1 ? "child entry" : "child entries"}{" "}
                together.
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="batch-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => stepTo(null)}
              >
                Back to family review
              </button>
              {childIndex > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => stepTo(childIndex - 1)}
                >
                  Previous child
                </button>
              )}
              <button className="primary" disabled={busy}>
                {busy ? "Saving…" : lastChild ? "Save family" : "Next child"}
              </button>
            </div>
          </form>
        ) : review ? (
          <>
            <h3 ref={heading} tabIndex={-1}>
              Confirm this family
            </h3>
            <p>
              Check each person. Choose an existing record when it is the same
              person.
            </p>
            {review.children.length === 0 && (
              <p role="status">
                There are no children left to save. Go back to add more names,
                or close this batch.
              </p>
            )}
            <p>
              <strong>Parents:</strong>{" "}
              {review.parents.map(labelOf).join(" and ")}
              {review.parents.length === 1 && " (other parent unrecorded)"}
            </p>
            <div inert={busy || undefined}>
              {["parents", "children"].map((kind) =>
                review[kind].map((row, i) => {
                  const siblings =
                    kind === "children" ? siblingMatches(row) : [];
                  const remove =
                    kind === "children"
                      ? () =>
                          setReview((current) => ({
                            ...current,
                            children: current.children.filter(
                              (_, index) => index !== i,
                            ),
                          }))
                      : null;
                  if (siblings.length)
                    return (
                      <DuplicateChildRow
                        key={kind + i}
                        row={row}
                        label={title(kind, i)}
                        matches={siblings}
                        change={(next) => change(kind, i, next)}
                        remove={remove}
                      />
                    );
                  return (
                    <React.Fragment key={kind + i}>
                      <ReviewRow
                        row={row}
                        label={title(kind, i)}
                        change={(next) => change(kind, i, next)}
                        locked={locked && kind === "parents"}
                        remove={remove}
                      />
                      {kind === "children" && conflictingChild(row) && (
                        <p role="alert">
                          {labelOf(row)} has different parents recorded.{" "}
                          <button
                            type="button"
                            onClick={() => correct(conflictingChild(row))}
                          >
                            Review recorded parents
                          </button>
                        </p>
                      )}
                      {!row.checked && (
                        <p>Check matches again after editing this name.</p>
                      )}
                      {row.choice === "new" &&
                        row.repeated &&
                        !row.matches.length && (
                          <label className="batch-checkbox">
                            <input
                              type="checkbox"
                              checked={row.distinct}
                              onChange={(e) =>
                                change(kind, i, {
                                  ...row,
                                  distinct: e.target.checked,
                                })
                              }
                            />
                            This line is a different person from the other line
                            with the same name
                          </label>
                        )}
                    </React.Fragment>
                  );
                }),
              )}
            </div>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="batch-actions">
              <button disabled={busy} onClick={back}>
                Back to text boxes
              </button>
              <button disabled={busy} onClick={() => checkNames(review)}>
                Check matches again
              </button>
              <button
                className="primary"
                disabled={busy || !ready}
                onClick={() => stepTo(0)}
              >
                Review child details
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              checkNames();
            }}
          >
            <h3 ref={heading} tabIndex={-1}>
              Enter family for {fullName(starter)}
            </h3>
            <label>
              Parents
              <textarea
                rows={2}
                value={parentText}
                readOnly={locked}
                onChange={(e) => setParentText(e.target.value)}
                aria-describedby="batch-parent-help"
              />
            </label>
            <p id="batch-parent-help">
              {locked
                ? "This generation records only the clan founder as the parent."
                : "Enter one parent per line, up to two. At least one parent must already be connected to a clan."}
            </p>
            {!locked && (
              <label className="batch-checkbox">
                <input
                  type="checkbox"
                  checked={unknown}
                  onChange={(e) => setUnknown(e.target.checked)}
                />{" "}
                Other parent unrecorded
              </label>
            )}
            <label>
              Children
              <textarea
                rows={7}
                value={childText}
                onChange={(e) => setChildText(e.target.value)}
                aria-describedby="batch-child-help"
              />
            </label>
            <p id="batch-child-help">
              Enter one child’s full name per line. Press Enter before adding
              the next child. Blank lines are ignored. Enter up to 30 children
              at a time.
            </p>
            <p role="status">
              {detected} {detected === 1 ? "child" : "children"} detected
            </p>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy || !detected}>
              {busy ? "Checking names…" : "Review family"}
            </button>
          </form>
        )}
        {correcting && (
          <MovePerson
            person={correcting}
            close={() => setCorrecting(null)}
            done={() => {
              setCorrecting(null);
              checkNames(review);
            }}
          />
        )}
      </div>
    </Modal>
  );
}
