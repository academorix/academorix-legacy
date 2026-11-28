"""Tests for the build box CloudFormation template and its change-set script (ACA-2388). No AWS call, no network.

    python3 -m unittest discover -s infra/build-box/cloudformation -p 'test_*.py' -v

They guard the three things that make an update of stack AcademorixBuildBox safe: the AMI is pinned (an SSM
parameter would resolve to a newer image and replace the instance), the instance's launch block device mapping never
changes (any change there replaces the instance), and the recorded disk sizes and Cloudflare Tunnel egress rules
match the box.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import unittest

try:
    import yaml
except ImportError:  # pragma: no cover - PyYAML ships with Ubuntu's python3
    yaml = None

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "build-box.yaml")
SCRIPT = os.path.join(HERE, "change-set.sh")

# The image box 1 runs (instance metadata, 28 Nov 2026). Changing it is a planned rebuild, not an update.
RUNNING_AMI = "ami-0b27c8d40b81d75ef"
# Root disk size the instance was launched with; the deployed stack's RootGb before ACA-2388.
LAUNCH_ROOT_GB = 60

TUNNEL_CIDRS = ("198.41.192.0/24", "198.41.200.0/24")


class _Tag:
    """A CloudFormation short-form intrinsic, e.g. !Ref X -> _Tag("Ref", "X")."""

    def __init__(self, name: str, value: object) -> None:
        self.name = name
        self.value = value

    def __eq__(self, other: object) -> bool:
        return isinstance(other, _Tag) and (self.name, self.value) == (other.name, other.value)

    def __repr__(self) -> str:
        return f"!{self.name} {self.value!r}"


def _load(path: str) -> dict:
    class Loader(yaml.SafeLoader):
        pass

    def construct(loader: yaml.SafeLoader, suffix: str, node: yaml.Node) -> _Tag:
        if isinstance(node, yaml.ScalarNode):
            value: object = loader.construct_scalar(node)
        elif isinstance(node, yaml.SequenceNode):
            value = loader.construct_sequence(node, deep=True)
        else:
            value = loader.construct_mapping(node, deep=True)
        return _Tag(suffix, value)

    Loader.add_multi_constructor("!", construct)
    with open(path, encoding="utf-8") as fh:
        return yaml.load(fh, Loader=Loader)  # noqa: S506 - SafeLoader subclass


def ref(name: str) -> _Tag:
    return _Tag("Ref", name)


@unittest.skipIf(yaml is None, "PyYAML not installed")
class TemplateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.t = _load(TEMPLATE)
        cls.params = cls.t["Parameters"]
        cls.res = cls.t["Resources"]

    def test_ami_is_pinned_to_the_running_image(self) -> None:
        ami = self.params["UbuntuAmi"]
        self.assertEqual(ami["Type"], "AWS::EC2::Image::Id")
        self.assertRegex(ami["Default"], r"^ami-[0-9a-f]{17}$")
        self.assertEqual(ami["Default"], RUNNING_AMI)
        self.assertEqual(self.res["Instance"]["Properties"]["ImageId"], ref("UbuntuAmi"))

    def test_no_parameter_resolves_from_ssm(self) -> None:
        for name, p in self.params.items():
            self.assertNotIn("SSM", p["Type"], f"{name} resolves again on every update")

    def test_data_disk_is_2048_gb_and_retained(self) -> None:
        self.assertEqual(self.params["DataGb"]["Default"], 2048)
        vol = self.res["DataVolume"]
        self.assertEqual(vol["Properties"]["Size"], ref("DataGb"))
        self.assertEqual(vol["DeletionPolicy"], "Retain")
        self.assertEqual(vol["UpdateReplacePolicy"], "Retain")

    def test_root_disk_is_recorded_at_1024_gb(self) -> None:
        self.assertEqual(self.params["RootGb"]["Default"], 1024)
        self.assertEqual(self.t["Outputs"]["RootGb"]["Value"], ref("RootGb"))

    def test_launch_block_device_mapping_never_changes(self) -> None:
        # Any change to BlockDeviceMappings other than DeleteOnTermination replaces the instance, so the root
        # volume size in the mapping stays at the launch value; RootGb must not feed it.
        self.assertEqual(self.params["RootGbAtLaunch"]["Default"], LAUNCH_ROOT_GB)
        mappings = self.res["Instance"]["Properties"]["BlockDeviceMappings"]
        self.assertEqual(len(mappings), 1)
        self.assertEqual(mappings[0]["DeviceName"], "/dev/sda1")
        self.assertEqual(
            mappings[0]["Ebs"],
            {
                "VolumeSize": ref("RootGbAtLaunch"),
                "VolumeType": "gp3",
                "Encrypted": True,
                "DeleteOnTermination": True,
            },
        )

    def test_cloudflare_tunnel_egress_rules(self) -> None:
        egress = self.res["Sg"]["Properties"]["SecurityGroupEgress"]
        rules = {(r["IpProtocol"], r["FromPort"], r["ToPort"], r["CidrIp"]) for r in egress}
        for cidr in TUNNEL_CIDRS:
            for proto in ("tcp", "udp"):
                self.assertIn((proto, 7844, 7844, cidr), rules)
        port_7844 = [r for r in egress if r["FromPort"] == 7844]
        self.assertEqual(len(port_7844), 4, "7844 open only to Cloudflare's two tunnel ranges")
        self.assertEqual({r["CidrIp"] for r in port_7844}, set(TUNNEL_CIDRS))

    def test_no_inbound_rule(self) -> None:
        self.assertNotIn("SecurityGroupIngress", self.res["Sg"]["Properties"])
        types = {r["Type"] for r in self.res.values()}
        self.assertNotIn("AWS::EC2::SecurityGroupIngress", types)

    def test_every_parameter_is_used(self) -> None:
        with open(TEMPLATE, encoding="utf-8") as fh:
            body = fh.read().split("\nConditions:", 1)[1]
        for name in self.params:
            self.assertRegex(body, rf"(!Ref {name}\b|Ref: {name}\b|\$\{{{name}\}})", f"{name} unused")


class ChangeSetScriptTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        with open(SCRIPT, encoding="utf-8") as fh:
            cls.text = fh.read()

    def test_is_executable_and_parses(self) -> None:
        self.assertTrue(os.access(SCRIPT, os.X_OK), "change-set.sh must be executable")
        bash = shutil.which("bash")
        if bash:
            subprocess.run([bash, "-n", SCRIPT], check=True)

    def test_never_executes_the_change_set(self) -> None:
        for line in self.text.splitlines():
            if "execute-change-set" in line:
                self.assertRegex(line.strip(), r"^(echo|#)", f"execute-change-set run, not printed: {line}")

    @unittest.skipIf(yaml is None, "PyYAML not installed")
    def test_passes_every_template_parameter_once(self) -> None:
        names = list(_load(TEMPLATE)["Parameters"])
        passed = re.findall(r"ParameterKey=([A-Za-z0-9]+),", self.text.split("create-change-set", 1)[1])
        self.assertCountEqual(passed, names)

    def test_pins_sizes_and_reads_the_ami_from_the_template(self) -> None:
        self.assertIn("ParameterKey=DataGb,ParameterValue=2048", self.text)
        self.assertIn("ParameterKey=RootGb,ParameterValue=1024", self.text)
        self.assertIn('ParameterKey=UbuntuAmi,ParameterValue="$pinned_ami"', self.text)
        self.assertIn('ParameterKey=RootGbAtLaunch,ParameterValue="$launch_root"', self.text)
        self.assertNotIn("UbuntuAmi,UsePreviousValue", self.text)

    def test_fails_on_replacement_or_removal(self) -> None:
        self.assertIn("Replacement!='False'", self.text)
        self.assertIn("Action=='Remove'", self.text)
        self.assertIn("exit 1", self.text)

    def test_ami_extraction_matches_the_template(self) -> None:
        awk = shutil.which("awk")
        if not awk:
            self.skipTest("awk not installed")
        prog = re.search(r"pinned_ami=\"\$\(awk '([^']+)'", self.text)
        self.assertIsNotNone(prog)
        out = subprocess.run([awk, prog.group(1), TEMPLATE], check=True, capture_output=True, text=True)
        self.assertEqual(out.stdout.strip(), RUNNING_AMI)


if __name__ == "__main__":
    unittest.main()
