import type { Element, Root } from "hast";
import { SKIP, visit } from "unist-util-visit";

export function rehypeWrapTables() {
	return (tree: Root) => {
		visit(tree, "element", (node, index, parent) => {
			if (node.tagName !== "table" || index === undefined || !parent) {
				return;
			}
			if (
				parent.type === "element" &&
				parent.tagName === "div" &&
				Array.isArray(parent.properties?.className) &&
				parent.properties.className.includes("table-wrapper")
			) {
				return;
			}

			const wrapper: Element = {
				type: "element",
				tagName: "div",
				properties: {
					className: ["table-wrapper"],
				},
				children: [node],
			};

			parent.children[index] = wrapper;
			return [SKIP, index + 1];
		});
	};
}
