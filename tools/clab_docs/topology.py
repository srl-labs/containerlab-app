"""Turn a clab fence into a progressively enhanced topology/YAML component.

Use inline YAML or `file="examples/fabric.clab.yml"` relative to docs_dir.
The source stays readable without JavaScript and is never interpolated into script.

`pin="right"` keeps the diagram beside the text that follows the fence, up to a
`<!-- /clab -->` line or the end of the page. `pin-placement="float"` keeps it over
the page in a corner of the window instead.
"""

from html import escape
from pathlib import Path
import json
import re
import shlex

from markdown import Extension
from markdown.preprocessors import Preprocessor
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import YamlLexer
import yaml


PIN_END = re.compile(r"<!--\s*/clab\s*-->")


class TopologyPreprocessor(Preprocessor):
    def __init__(self, md, docs_dir):
        super().__init__(md)
        self.docs_dir = Path(docs_dir).resolve()

    def read_asset(self, value):
        path = (self.docs_dir / value).resolve()
        if not path.is_relative_to(self.docs_dir):
            raise ValueError(f"Topology asset must be inside docs_dir: {value}")
        return path.read_text(encoding="utf-8")

    def component(self, options, body):
        toggles = {"borderless", "heading", "toolbar", "inspector", "footer", "controls", "transparent", "node-labels", "link-hover", "hover-cards", "node-drag", "zoom", "pan"}
        choices = {
            "theme": {"auto", "light", "dark"},
            "grid": {"dots", "lines", "none"},
            "link-labels": {"show-all", "on-select", "hide"},
            "link-style": {"straight", "elbow", "curve"},
            "layout": {"force", "auto"},
            "loading": {"eager", "lazy"},
            "pin": {"left", "right"},
            "pin-placement": {"auto", "inside", "outside", "float"},
            "pin-anchor": {"top", "bottom"},
        }
        # What the section of a pinned diagram takes; the diagram itself knows none of these.
        pinning = {"pin", "pin-placement", "pin-anchor", "pin-width", "pin-label", "pin-follow", "pin-auto-refs", "pin-sidebar"}
        toggles |= {"pin-follow", "pin-auto-refs"}
        allowed = {"title", "file", "annotations", "view", "height", "filename", "fit-padding", "link-curvature"} | toggles | choices.keys() | pinning
        unknown = options.keys() - allowed
        if unknown:
            raise ValueError(f"Unknown clab fence options: {', '.join(sorted(unknown))}")
        source = self.read_asset(options["file"]) if "file" in options else body
        if "file" in options and body.strip():
            raise ValueError("A clab fence accepts a file or inline YAML, not both")
        data = yaml.safe_load(source)
        if not isinstance(data, dict) or not isinstance(data.get("topology"), dict):
            raise ValueError("A clab fence needs a containerlab topology mapping")
        if not isinstance(data["topology"].get("nodes"), dict) or not data["topology"]["nodes"]:
            raise ValueError("A clab fence needs at least one node")
        view = options.get("view", "topology")
        if view not in {"topology", "yaml", "split"}:
            raise ValueError(f"Unknown topology view: {view}")
        for option in toggles & options.keys():
            if options[option] not in {"true", "false"}:
                raise ValueError(f"{option} must be true or false")
        for option in choices.keys() & options.keys():
            if options[option] not in choices[option]:
                raise ValueError(f"Unknown {option}: {options[option]}")
        if "fit-padding" in options and not 0 <= float(options["fit-padding"]) <= 2:
            raise ValueError("fit-padding must be between 0 and 2")
        if "link-curvature" in options and not 0.2 <= float(options["link-curvature"]) <= 1:
            raise ValueError("link-curvature must be between 0.2 and 1")
        pinned = "pin" in options
        if not pinned and pinning & options.keys():
            raise ValueError(f"{', '.join(sorted(pinning & options.keys()))} needs pin=\"left\" or pin=\"right\"")
        if "pin-width" in options and not 300 <= int(options["pin-width"]) <= 900:
            raise ValueError("pin-width must be between 300 and 900 pixels")
        if "pin-anchor" in options and options.get("pin-placement") != "float":
            raise ValueError('pin-anchor needs pin-placement="float"')
        height = int(options.get("height", "460"))
        if not 240 <= height <= 1000:
            raise ValueError("Topology height must be between 240 and 1000 pixels")
        title = options.get("title", str(data.get("name", "Network topology")))
        filename = options.get("filename", Path(options.get("file", "topology.clab.yml")).name)
        attrs = {"title": title, "view": view, "filename": filename}
        # A pinned diagram fits its height to the window, unless the page asks for one.
        if not pinned or "height" in options:
            attrs["height"] = str(height)
        if options.get("borderless") == "true":
            attrs["borderless"] = ""
        for option in sorted((toggles - {"borderless"} | choices.keys() | {"fit-padding", "link-curvature"}) & options.keys() - pinning):
            attrs[option] = options[option]
        if "annotations" in options:
            annotations = self.read_asset(options["annotations"])
            if not isinstance(json.loads(annotations), dict):
                raise ValueError("Topology annotations must be a JSON object")
            attrs["annotations"] = annotations
        attributes = " ".join(f'{key}="{escape(value, quote=True)}"' for key, value in attrs.items())
        # Highlight each line independently so selection can reveal the matching YAML.
        lexer, formatter = YamlLexer(), HtmlFormatter(nowrap=True)
        lines = source.rstrip("\n").split("\n")
        code = "\n".join(
            f'<span class="clab-code-line" data-line="{i}">'
            f'{highlight(line, lexer, formatter).rstrip(chr(10)) or " "}</span>'
            for i, line in enumerate(lines, 1)
        )
        component = (
            f'<clab-topology class="no-copy" data-clab-generated {attributes}>'
            f'<pre data-clab-source hidden>{escape(source)}</pre>'
            f'<pre class="clab-source"><code>{code}</code></pre>'
            '<span data-clab-end hidden></span>'
            '</clab-topology>'
        )
        if not pinned:
            return f'<div class="clab-example">{component}</div>'
        # The section stays open: the text that follows the fence belongs to it. The node names
        # let the page mark them in that text before the viewer is loaded.
        section = {"side": options["pin"], "nodes": " ".join(str(name) for name in data["topology"]["nodes"])}
        for option, attribute in {
            "pin-placement": "placement", "pin-anchor": "anchor", "pin-width": "width", "pin-label": "label",
            "pin-follow": "follow", "pin-auto-refs": "auto-refs", "pin-sidebar": "sidebar",
        }.items():
            if option in options:
                section[attribute] = options[option]
        section_attributes = " ".join(f'{key}="{escape(value, quote=True)}"' for key, value in section.items())
        return f'<clab-pinned {section_attributes}>{component}'

    def run(self, lines):
        output, i = [], 0
        # Leave other fences (including examples of this syntax) untouched.
        outer_fence = None
        # A pinned diagram opens a section that the end mark, the next pinned diagram, or the end of the page closes.
        pinned = False

        def close_section():
            nonlocal pinned
            pinned = False
            # A blank line on each side keeps the tag a block of its own, also as the last line of the page.
            output.extend(["", self.md.htmlStash.store("</clab-pinned>"), "", ""])

        while i < len(lines):
            line = lines[i]
            fence = re.match(r"^(`{3,}|~{3,})(.*)$", line)
            if outer_fence:
                output.append(line)
                if re.fullmatch(re.escape(outer_fence[0]) + "{" + str(len(outer_fence)) + r",}\s*", line):
                    outer_fence = None
            elif fence and re.match(r"clab(?:\s|$)", fence[2]):
                options = dict(part.split("=", 1) for part in shlex.split(fence[2][4:].strip()))
                body = []
                i += 1
                while i < len(lines) and lines[i].strip() != fence[1]:
                    body.append(lines[i])
                    i += 1
                if i == len(lines):
                    raise ValueError("Unclosed clab fence")
                html = self.component(options, "\n".join(body) + "\n")
                if "pin" in options:
                    if pinned:
                        close_section()
                    pinned = True
                output.extend(["", self.md.htmlStash.store(html), ""])
            elif PIN_END.fullmatch(line.strip()):
                if not pinned:
                    raise ValueError("<!-- /clab --> needs a pinned clab fence before it")
                close_section()
            else:
                output.append(line)
                if fence:
                    outer_fence = fence[1]
            i += 1
        if pinned:
            close_section()
        return output


class TopologyExtension(Extension):
    def __init__(self, **kwargs):
        self.config = {"docs_dir": ["docs", "Root for topology assets"]}
        super().__init__(**kwargs)

    def extendMarkdown(self, md):
        # The section of a pinned diagram is written as a tag that opens and one that closes:
        # as a block, neither is wrapped in a paragraph.
        md.block_level_elements.append("clab-pinned")
        md.preprocessors.register(TopologyPreprocessor(md, self.getConfig("docs_dir")), "clab-topology", 29)


def makeExtension(**kwargs):
    return TopologyExtension(**kwargs)
