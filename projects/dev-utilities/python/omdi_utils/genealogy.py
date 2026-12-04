"""Balanced n-ary Partner Genealogy Tree & Reporting (`omdi/genedit`).

Modernizes `TreeNode.java`, `TreeIterator.java`, `GeneologyFactory.java`,
`AggregateSalesReport.java`, `ReferralsReport.java`, `example.htm`, and `dbmod.sql`.

Key rules from legacy `TreeNode.java` / `GeneologyFactory.java`:
- Standard partner branch limit: 3 direct children.
- Diamond partner branch limit: 6 direct children (`is_diamond=True` -> `branch_limit=6`).
- Balanced auto-placement (`add_child_auto` / `calculate_free`): attaches directly if
  capacity remains; otherwise locates the shallowest node with available slots and
  fewest current children to keep the downline tree breadth-balanced.
- Locked nodes (`locked=True` / `isFixed`) cannot be removed or swapped.
- Downline Aggregate Sales Report & Referrals Report.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Tuple


@dataclass
class SaleRecord:
    """Single monthly sales entry for a partner."""

    period: str  # e.g. "2025-01"
    amount: float


@dataclass
class PartnerData:
    """Partner metadata (`GeneologyNode` + `dbmod.sql` referrals/account columns)."""

    user_id: str
    name: str
    is_diamond: bool = False
    locked: bool = False
    active: bool = True
    referred_by: Optional[str] = None
    bonus_paid: bool = False
    sales: List[SaleRecord] = field(default_factory=list)

    @property
    def total_personal_sales(self) -> float:
        return round(sum(s.amount for s in self.sales), 2)

    def to_dict(self) -> dict:
        return {
            "user_id": self.user_id,
            "name": self.name,
            "is_diamond": self.is_diamond,
            "locked": self.locked,
            "active": self.active,
            "referred_by": self.referred_by,
            "bonus_paid": self.bonus_paid,
            "personal_sales": self.total_personal_sales,
            "sales": [{"period": s.period, "amount": s.amount} for s in self.sales],
        }


class TreeNode:
    """Balanced n-ary genealogy tree node (`TreeNode.java`)."""

    def __init__(self, data: PartnerData, branch_limit: Optional[int] = None) -> None:
        self.data = data
        self.parent: Optional[TreeNode] = None
        self.children: List[TreeNode] = []
        if branch_limit is not None:
            self.branch_limit = branch_limit
        else:
            self.branch_limit = 6 if data.is_diamond else 3

    @property
    def user_id(self) -> str:
        return self.data.user_id

    @property
    def is_locked(self) -> bool:
        return self.data.locked

    @property
    def is_active(self) -> bool:
        return self.data.active

    def set_diamond(self, is_diamond: bool) -> None:
        new_limit = 6 if is_diamond else 3
        if new_limit < len(self.children):
            raise ValueError(
                f"Cannot downgrade {self.user_id} to branch_limit={new_limit}; already has {len(self.children)} children"
            )
        self.data.is_diamond = is_diamond
        self.branch_limit = new_limit

    def has_free_slot(self) -> bool:
        return self.branch_limit == 0 or len(self.children) < self.branch_limit

    def add_child(self, child: "TreeNode") -> bool:
        """Attach `child` directly if under `branch_limit` (`TreeNode.addChild`)."""
        if child is self:
            raise ValueError("Cannot add a node as its own child")
        if self.has_free_slot():
            if child.parent is not None:
                child.parent.remove_child(child)
            self.children.append(child)
            child.parent = self
            return True
        return False

    def calculate_free(self) -> "TreeNode":
        """Find the shallowest node with an open slot and fewest existing children."""
        best_node: Optional[TreeNode] = None
        best_key: Optional[Tuple[int, int]] = None
        queue: deque[Tuple[TreeNode, int]] = deque([(self, 0)])

        while queue:
            node, depth = queue.popleft()
            if node.has_free_slot():
                key = (depth, len(node.children))
                if best_key is None or key < best_key:
                    best_key = key
                    best_node = node
            # Only descend if we haven't already found a strictly shallower free node
            if best_key is None or depth + 1 <= best_key[0]:
                for child in node.children:
                    queue.append((child, depth + 1))

        assert best_node is not None
        return best_node

    def add_child_auto(self, child: "TreeNode") -> "TreeNode":
        """Place `child` directly or at the best balanced downline slot (`addChildAuto`)."""
        if self.add_child(child):
            return self
        target = self.calculate_free()
        if not target.add_child(child):
            raise RuntimeError("No free slot available in tree")
        return target

    def remove_child(self, child: "TreeNode") -> bool:
        if child in self.children and not child.is_locked:
            self.children.remove(child)
            child.parent = None
            return True
        return False

    def remove_self(self) -> bool:
        if self.parent is not None:
            return self.parent.remove_child(self)
        return False

    def get_index(self) -> int:
        if self.parent is None:
            return -1
        return self.parent.children.index(self)

    def calculate_depth(self) -> int:
        """Tree height in levels (1 for a single root node, matching `TreeNode.calculateDepth`)."""
        max_d = 0
        for _, depth in self.iter_dfs():
            if depth > max_d:
                max_d = depth
        return max_d + 1

    def iter_dfs(self, _depth: int = 0) -> List[Tuple["TreeNode", int]]:
        """Post-order DFS matching `TreeNode._forAll`."""
        out: List[Tuple[TreeNode, int]] = []
        for child in self.children:
            out.extend(child.iter_dfs(_depth + 1))
        out.append((self, _depth))
        return out

    def iter_bfs(self) -> List[Tuple["TreeNode", int]]:
        """Level-order BFS matching `TreeNode.forAllBredth`."""
        out: List[Tuple[TreeNode, int]] = []
        queue: deque[Tuple[TreeNode, int]] = deque([(self, 0)])
        while queue:
            node, depth = queue.popleft()
            out.append((node, depth))
            for child in node.children:
                queue.append((child, depth + 1))
        return out

    def get_levels(self) -> List[List["TreeNode"]]:
        """Group nodes by level (`TreeNode.getLevels`)."""
        levels: List[List[TreeNode]] = []
        for node, depth in self.iter_bfs():
            while len(levels) <= depth:
                levels.append([])
            levels[depth].append(node)
        return levels

    def for_all(self, callback: Callable[["TreeNode", int], None]) -> None:
        for node, depth in self.iter_dfs():
            callback(node, depth)

    def for_all_breadth(self, callback: Callable[["TreeNode", int], None]) -> None:
        for node, depth in self.iter_bfs():
            callback(node, depth)

    def find(self, user_id: str) -> Optional["TreeNode"]:
        for node, _ in self.iter_bfs():
            if node.user_id == user_id:
                return node
        return None

    def to_parent_child_string(self) -> str:
        """Legacy `parent^child` string representation (`TreeNode.toString`)."""
        lines = []
        for node, _ in self.iter_dfs():
            if node.parent is not None:
                lines.append(f"{node.parent.user_id}^{node.user_id}")
            else:
                lines.append(node.user_id)
        return "\n".join(lines)

    def to_dict(self) -> dict:
        return {
            **self.data.to_dict(),
            "branch_limit": self.branch_limit,
            "parent_id": self.parent.user_id if self.parent else None,
            "children": [c.to_dict() for c in self.children],
        }


class GenealogyTree:
    """High-level partner genealogy manager with placement, swap, and reports."""

    def __init__(self, root: TreeNode) -> None:
        self.root = root
        self.unplaced: List[PartnerData] = []

    def find(self, user_id: str) -> Optional[TreeNode]:
        return self.root.find(user_id)

    def add_partner(
        self,
        partner: PartnerData,
        parent_id: Optional[str] = None,
        auto_balance: bool = True,
    ) -> Tuple[TreeNode, TreeNode]:
        """Add a partner to `parent_id` (or root). Returns `(new_node, actual_parent)`."""
        if self.find(partner.user_id) is not None:
            raise ValueError(f"Duplicate partner user_id: {partner.user_id}")
        anchor = self.find(parent_id) if parent_id else self.root
        if anchor is None:
            raise KeyError(f"Parent partner not found: {parent_id}")
        node = TreeNode(partner)
        if auto_balance:
            actual_parent = anchor.add_child_auto(node)
        else:
            if not anchor.add_child(node):
                raise ValueError(
                    f"Parent {anchor.user_id} is at capacity ({anchor.branch_limit})"
                )
            actual_parent = anchor
        return node, actual_parent

    def add_unplaced(self, partner: PartnerData) -> None:
        self.unplaced.append(partner)

    def place_unplaced(self, user_id: str, parent_id: Optional[str] = None) -> Tuple[TreeNode, TreeNode]:
        for idx, p in enumerate(self.unplaced):
            if p.user_id == user_id:
                partner = self.unplaced.pop(idx)
                return self.add_partner(partner, parent_id=parent_id, auto_balance=True)
        raise KeyError(f"Unplaced partner not found: {user_id}")

    def swap(self, id_a: str, id_b: str) -> None:
        """Swap two unlocked partners' positions in the tree (matching `example.htm` SWAP).

        Swaps partner identities/data in place while enforcing branch-limit constraints
        (e.g., cannot move a non-Diamond partner with limit 3 into a slot holding >3 children).
        """
        if id_a == id_b:
            return
        node_a = self.find(id_a)
        node_b = self.find(id_b)
        if node_a is None or node_b is None:
            raise KeyError(f"Partner not found for swap: {id_a}, {id_b}")
        if node_a.is_locked or node_b.is_locked:
            raise PermissionError("Cannot swap locked partner node")

        limit_a = 6 if node_a.data.is_diamond else 3
        limit_b = 6 if node_b.data.is_diamond else 3
        if len(node_a.children) > limit_b or len(node_b.children) > limit_a:
            raise ValueError(
                "Swap violates branch limit (Diamond slot with >3 children cannot swap with non-Diamond)"
            )

        node_a.data, node_b.data = node_b.data, node_a.data
        node_a.branch_limit = 6 if node_a.data.is_diamond else 3
        node_b.branch_limit = 6 if node_b.data.is_diamond else 3

    def aggregate_sales_report(
        self,
        partner_id: Optional[str] = None,
        from_period: Optional[str] = None,
        to_period: Optional[str] = None,
    ) -> dict:
        """Port of `AggregateSalesReport.java`: aggregate personal + downline sales by month."""
        start = self.find(partner_id) if partner_id else self.root
        if start is None:
            raise KeyError(f"Partner not found: {partner_id}")

        by_period: Dict[str, float] = {}
        member_totals: List[dict] = []
        grand_total = 0.0

        for node, depth in start.iter_bfs():
            node_sum = 0.0
            for rec in node.data.sales:
                if from_period and rec.period < from_period:
                    continue
                if to_period and rec.period > to_period:
                    continue
                by_period[rec.period] = round(by_period.get(rec.period, 0.0) + rec.amount, 2)
                node_sum += rec.amount
            node_sum = round(node_sum, 2)
            grand_total = round(grand_total + node_sum, 2)
            member_totals.append(
                {
                    "user_id": node.user_id,
                    "name": node.data.name,
                    "depth": depth,
                    "is_diamond": node.data.is_diamond,
                    "sales_total": node_sum,
                }
            )

        monthly = [
            {"period": p, "total": by_period[p]}
            for p in sorted(by_period.keys())
        ]
        return {
            "partner_id": start.user_id,
            "partner_name": start.data.name,
            "downline_count": len(member_totals) - 1,
            "total_sales": grand_total,
            "monthly": monthly,
            "members": member_totals,
        }

    def referrals_report(self, sponsor_id: str) -> dict:
        """Port of `ReferralsReport.java`: list all placed & unplaced partners referred by `sponsor_id`."""
        placed_refs: List[dict] = []
        for node, depth in self.root.iter_bfs():
            if node.data.referred_by == sponsor_id:
                placed_refs.append(
                    {
                        "user_id": node.user_id,
                        "name": node.data.name,
                        "placed": True,
                        "parent_id": node.parent.user_id if node.parent else None,
                        "depth": depth,
                        "is_diamond": node.data.is_diamond,
                        "bonus_paid": node.data.bonus_paid,
                        "personal_sales": node.data.total_personal_sales,
                    }
                )
        unplaced_refs = [
            {
                "user_id": p.user_id,
                "name": p.name,
                "placed": False,
                "parent_id": None,
                "depth": None,
                "is_diamond": p.is_diamond,
                "bonus_paid": p.bonus_paid,
                "personal_sales": p.total_personal_sales,
            }
            for p in self.unplaced
            if p.referred_by == sponsor_id
        ]
        all_refs = placed_refs + unplaced_refs
        return {
            "sponsor_id": sponsor_id,
            "referral_count": len(all_refs),
            "placed_count": len(placed_refs),
            "unplaced_count": len(unplaced_refs),
            "referrals": all_refs,
        }

    def to_dict(self) -> dict:
        return {
            "depth": self.root.calculate_depth(),
            "node_count": len(self.root.iter_bfs()),
            "root": self.root.to_dict(),
            "unplaced": [u.to_dict() for u in self.unplaced],
        }

    @classmethod
    def sample_tree(cls) -> "GenealogyTree":
        """Build a sample partner network modeled on `example.htm` + Diamond partner."""
        root = TreeNode(
            PartnerData(
                user_id="100",
                name="Bill",
                is_diamond=True,
                sales=[SaleRecord("2025-01", 4200.0), SaleRecord("2025-02", 5100.0)],
            )
        )
        tree = cls(root)
        seed = [
            ("101", "Ted", False, "100", True, [SaleRecord("2025-01", 1850.0), SaleRecord("2025-02", 2100.0)]),
            ("102", "Fred", False, "100", True, [SaleRecord("2025-01", 2400.0), SaleRecord("2025-02", 1950.0)]),
            ("103", "Larry", False, "102", False, [SaleRecord("2025-02", 1200.0)]),
            ("104", "Alice", True, "100", True, [SaleRecord("2025-01", 3100.0), SaleRecord("2025-02", 3450.0)]),
            ("105", "Carol", False, "101", False, [SaleRecord("2025-02", 950.0)]),
        ]
        # Place Ted, Fred, Alice directly under Bill (Diamond limit=6); Larry under Fred; Carol under Ted
        tree.add_partner(PartnerData("101", "Ted", False, False, True, "100", True, seed[0][5]), "100", False)
        tree.add_partner(PartnerData("102", "Fred", False, False, True, "100", True, seed[1][5]), "100", False)
        tree.add_partner(PartnerData("104", "Alice", True, False, True, "100", True, seed[3][5]), "100", False)
        tree.add_partner(PartnerData("103", "Larry", False, False, True, "102", False, seed[2][5]), "102", False)
        tree.add_partner(PartnerData("105", "Carol", False, False, True, "101", False, seed[4][5]), "101", False)
        tree.add_unplaced(PartnerData("1", "Mary", False, False, True, "100", False, [SaleRecord("2025-02", 400.0)]))
        tree.add_unplaced(PartnerData("2", "Jane", False, False, True, "104", False, [SaleRecord("2025-02", 650.0)]))
        return tree
