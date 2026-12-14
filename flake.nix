{
  description = "Slick, a Slack client mod (bring your own Slack)";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      pins = builtins.fromJSON (builtins.readFile ./packaging/nix/pins.json);
      electron = pkgs."electron_${toString pins.electron}";
      slick = pkgs.callPackage ./packaging/nix { src = self; };
    in {
      packages.${system} = { inherit slick; default = slick; };
      devShells.${system}.default = pkgs.mkShell {
        packages = with pkgs; [ bun nodejs_24 shellcheck git ];
        # Use nixpkgs' Electron so desktop dev runs on NixOS.
        shellHook = ''
          if [ -z "''${ELECTRON_OVERRIDE_DIST_PATH:-}" ]; then
            export ELECTRON_OVERRIDE_DIST_PATH="${electron}/libexec/electron"
            export ELECTRON_SKIP_BINARY_DOWNLOAD=1
          fi
        '';
      };
      overlays.default = final: prev: {
        slick = final.callPackage ./packaging/nix { src = self; };
      };
      apps.${system}.default = {
        type = "app";
        program = "${slick}/bin/slick";
        meta.description = "Run Slick with an installed Slack app";
      };
    };
}
