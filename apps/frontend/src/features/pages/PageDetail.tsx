import { useLocale } from "../../i18n/LocaleContext";
import {
    BoldOutlined,
    DeleteOutlined,
    ItalicOutlined,
    PlusOutlined,
    SaveOutlined,
    UndoOutlined,
    RedoOutlined,
    UnderlineOutlined,
} from "@ant-design/icons";
import { Alert, Button, Input, Modal, Select, Space, Spin, Tag, Tooltip } from "antd";
import { PAGE_FONTS, type NoteBlock, type NoteDetail } from "@ticket/shared";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useLocation } from "react-router-dom";
import { pageApi } from "./PageApi";
import { ticketError } from "../tickets/TicketApi";
import { ShareButton } from "../resources/ShareButton";
import { useTicketTabs } from "../tickets/TicketTabContext";

const newBlock = (): NoteBlock => ({
    type: "paragraph",
    text: "",
    font: "Inter",
    size: 16,
    color: "#1f2937",
    highlight: null,
    bold: false,
    italic: false,
    underline: false,
});
const blockTypes = [
    { value: "paragraph", label: "Paragraph" },
    { value: "heading_1", label: "Heading 1" },
    { value: "heading_2", label: "Heading 2" },
    { value: "bulleted_list_item", label: "Bullet" },
    { value: "numbered_list_item", label: "Numbered" },
];
type NoteSnapshot = { title: string; blocks: NoteBlock[]; active: number };

function Editor({ initial, reload }: { initial: NoteDetail; reload: () => void }) {
    const { t: tr } = useLocale();
    const [page, setPage] = useState(initial),
        [title, setTitle] = useState(initial.title),
        [blocks, setBlocks] = useState(initial.blocks.length ? initial.blocks : [newBlock()]),
        [busy, setBusy] = useState(false),
        [error, setError] = useState(""),
        [active, setActive] = useState(0);
    const [past, setPast] = useState<NoteSnapshot[]>([]);
    const [future, setFuture] = useState<NoteSnapshot[]>([]);
    const { remember } = useTicketTabs(),
        { pathname } = useLocation(),
        navigate = useNavigate(),
        [modal, holder] = Modal.useModal();
    useEffect(() => remember(pathname, page.title), [remember, pathname, page.title]);
    const selected = blocks[active];
    const dirty =
        title !== page.title ||
        JSON.stringify(blocks) !== JSON.stringify(page.blocks.length ? page.blocks : [newBlock()]);
    useEffect(() => {
        if (!dirty) return;
        const fn = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = "";
        };
        window.addEventListener("beforeunload", fn);
        return () => window.removeEventListener("beforeunload", fn);
    }, [dirty]);
    function snapshot() {
        return { title, blocks, active };
    }
    function record() {
        setPast((old) => [...old.slice(-49), snapshot()]);
        setFuture([]);
    }
    function restore(value: NoteSnapshot) {
        setTitle(value.title);
        setBlocks(value.blocks);
        setActive(Math.min(value.active, value.blocks.length - 1));
    }
    function undo() {
        const value = past.at(-1);
        if (!value) return;
        setFuture((old) => [...old.slice(-49), snapshot()]);
        setPast((old) => old.slice(0, -1));
        restore(value);
    }
    function redo() {
        const value = future.at(-1);
        if (!value) return;
        setPast((old) => [...old.slice(-49), snapshot()]);
        setFuture((old) => old.slice(0, -1));
        restore(value);
    }
    function patch(index: number, value: Partial<NoteBlock>) {
        record();
        setBlocks((old) => old.map((b, i) => (i === index ? { ...b, ...value } : b)));
    }
    const disabled = !page.canEdit || busy;
    async function save() {
        setBusy(true);
        setError("");
        try {
            const saved = await pageApi.update(page.id, title, blocks, page.version);
            setPage(saved);
            setTitle(saved.title);
            setBlocks(saved.blocks.length ? saved.blocks : [newBlock()]);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section
            className="tm-feature-page tm-page-editor"
            onKeyDown={(e) => {
                if (disabled || !(e.ctrlKey || e.metaKey)) return;
                const key = e.key.toLowerCase();
                if (key === "s") {
                    e.preventDefault();
                    if (dirty && title.trim()) void save();
                } else if (key === "z" || key === "y") {
                    e.preventDefault();
                    if (key === "y" || e.shiftKey) redo();
                    else undo();
                }
            }}
        >
            {holder}
            <div className="tm-page-toolbar">
                <Link to={"/spaces/" + page.spaceId + "/pages"}>
                    {page.spaceName} {tr("/ Pages")}
                </Link>
                <Space wrap>
                    {page.canDelete && (
                        <ShareButton kind="pages" id={page.id} spaceId={page.spaceId} />
                    )}
                    {page.canDelete && (
                        <Button
                            danger
                            icon={<DeleteOutlined />}
                            onClick={() =>
                                modal.confirm({
                                    title: tr("Delete page?"),
                                    content: page.title,
                                    okButtonProps: { danger: true },
                                    onOk: async () => {
                                        try {
                                            await pageApi.remove(page.id);
                                            navigate("/spaces/" + page.spaceId + "/pages");
                                        } catch (e) {
                                            setError(ticketError(e));
                                        }
                                    },
                                })
                            }
                        >
                            {tr("Delete")}
                        </Button>
                    )}
                    <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        loading={busy}
                        disabled={disabled || !title.trim() || !dirty}
                        onClick={() => void save()}
                    >
                        {tr("Save page")}
                    </Button>
                </Space>
            </div>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={<Button onClick={reload}>{tr("Reload")}</Button>}
                />
            )}
            <div className="tm-note-document">
                <Input
                    variant="borderless"
                    aria-label={tr("Note title")}
                    className="tm-note-title"
                    value={title}
                    readOnly={disabled}
                    maxLength={500}
                    onChange={(e) => {
                        record();
                        setTitle(e.target.value);
                    }}
                />
                <Tag>
                    {page.canEdit ? (dirty ? tr("Unsaved changes") : tr("Saved")) : tr("Read only")}
                </Tag>
                {!disabled && selected && (
                    <div className="tm-editor-tools">
                        <Button
                            icon={<UndoOutlined />}
                            aria-label={tr("Undo")}
                            title={tr("Undo (Ctrl+Z)")}
                            disabled={!past.length}
                            onClick={undo}
                        />
                        <Button
                            icon={<RedoOutlined />}
                            aria-label={tr("Redo")}
                            title={tr("Redo (Ctrl+Shift+Z)")}
                            disabled={!future.length}
                            onClick={redo}
                        />
                        <Select
                            aria-label={tr("Block type")}
                            value={selected.type}
                            options={blockTypes}
                            onChange={(type) =>
                                patch(active, {
                                    type,
                                    size:
                                        type === "heading_1" ? 28 : type === "heading_2" ? 22 : 16,
                                })
                            }
                            style={{ width: 128 }}
                        />
                        <Select
                            aria-label={tr("Font family")}
                            value={selected.font}
                            options={PAGE_FONTS.map((f) => ({ value: f, label: f }))}
                            onChange={(font) => patch(active, { font })}
                            style={{ width: 120 }}
                        />
                        <Select
                            aria-label={tr("Font size")}
                            value={selected.size}
                            options={[10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48].map(
                                (size) => ({ value: size, label: String(size) }),
                            )}
                            onChange={(size) => patch(active, { size })}
                            style={{ width: 70 }}
                        />
                        <Tooltip title={tr("Text color")}>
                            <label>
                                {tr("Text")}{" "}
                                <input
                                    aria-label={tr("Text color")}
                                    type="color"
                                    value={selected.color}
                                    onChange={(e) => patch(active, { color: e.target.value })}
                                />
                            </label>
                        </Tooltip>
                        <Tooltip title={tr("Highlight")}>
                            <label>
                                {tr("Highlight")}{" "}
                                <input
                                    aria-label={tr("Highlight color")}
                                    type="color"
                                    value={selected.highlight ?? "#ffffff"}
                                    onChange={(e) => patch(active, { highlight: e.target.value })}
                                />
                            </label>
                        </Tooltip>
                        <Button
                            aria-label={tr("Clear highlight")}
                            onClick={() => patch(active, { highlight: null })}
                        >
                            {tr("Clear")}
                        </Button>
                        <Button
                            aria-label={tr("Bold")}
                            type={selected.bold ? "primary" : "default"}
                            icon={<BoldOutlined />}
                            onClick={() => patch(active, { bold: !selected.bold })}
                        />
                        <Button
                            aria-label={tr("Italic")}
                            type={selected.italic ? "primary" : "default"}
                            icon={<ItalicOutlined />}
                            onClick={() => patch(active, { italic: !selected.italic })}
                        />
                        <Button
                            aria-label={tr("Underline")}
                            type={selected.underline ? "primary" : "default"}
                            icon={<UnderlineOutlined />}
                            onClick={() => patch(active, { underline: !selected.underline })}
                        />
                        <Button
                            aria-label={tr("Uppercase")}
                            onClick={() => patch(active, { text: selected.text.toUpperCase() })}
                        >
                            AA
                        </Button>
                        <Button
                            aria-label={tr("Lowercase")}
                            onClick={() => patch(active, { text: selected.text.toLowerCase() })}
                        >
                            aa
                        </Button>
                    </div>
                )}
                {blocks.map((b, i) => (
                    <div
                        key={i}
                        className={"tm-note-block " + (active === i && !disabled ? "selected" : "")}
                    >
                        {b.type === "bulleted_list_item" && <span>•</span>}
                        {b.type === "numbered_list_item" && <span>{i + 1}.</span>}
                        <Input.TextArea
                            aria-label={"Note block " + (i + 1)}
                            variant="borderless"
                            value={b.text}
                            autoSize={{ minRows: 1 }}
                            maxLength={5000}
                            readOnly={disabled}
                            onFocus={() => setActive(i)}
                            onChange={(e) => patch(i, { text: e.target.value })}
                            placeholder={tr("Type your note...")}
                            style={{
                                fontFamily: b.font,
                                fontSize: b.size,
                                color: b.color,
                                background: b.highlight ?? "transparent",
                                fontWeight: b.bold ? 700 : 400,
                                fontStyle: b.italic ? "italic" : "normal",
                                textDecoration: b.underline ? "underline" : "none",
                            }}
                        />
                        {!disabled && (
                            <Button
                                type="text"
                                icon={<DeleteOutlined />}
                                aria-label={"Remove block " + (i + 1)}
                                disabled={blocks.length <= 1}
                                onClick={() => {
                                    record();
                                    setBlocks((old) => old.filter((_, j) => i !== j));
                                    setActive(0);
                                }}
                            />
                        )}
                    </div>
                ))}
                {!disabled && (
                    <Button
                        type="dashed"
                        icon={<PlusOutlined />}
                        disabled={blocks.length >= 100}
                        onClick={() => {
                            record();
                            setActive(blocks.length);
                            setBlocks((old) => [...old, newBlock()]);
                        }}
                    >
                        {tr("Add block")}
                    </Button>
                )}
            </div>
        </section>
    );
}
export default function PageDetail() {
    const { t: tr } = useLocale();
    const { id } = useParams();
    const [page, setPage] = useState<NoteDetail | null>(null),
        [error, setError] = useState(""),
        [rev, setRev] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        if (id)
            pageApi
                .get(id, c.signal)
                .then(setPage)
                .catch((e) => {
                    if (!c.signal.aborted) setError(ticketError(e));
                });
        return () => c.abort();
    }, [id, rev]);
    return error ? (
        <Alert type="error" title={error} action={<Link to="/pages">{tr("Back to pages")}</Link>} />
    ) : page && page.id === id ? (
        <Editor key={id + "/" + rev} initial={page} reload={() => setRev((n) => n + 1)} />
    ) : (
        <Spin />
    );
}
