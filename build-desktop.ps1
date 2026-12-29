# Build the Windows x64 release. Add -Test to run the suite or -Run to open the app.
[CmdletBinding()]
param(
    [switch] $Test,
    [switch] $Run,
    [switch] $Updater
)

$ErrorActionPreference = 'Stop'
$toolchain = 'stable-x86_64-pc-windows-msvc'

function Get-AppraiserFallbackLibraries {
    # Rust normally discovers Visual Studio on its own. Some installations
    # provide the linker but ship only the OneCore version of the x64 CRT.
    $finder = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path -LiteralPath $finder)) { return }
    $instances = & $finder -all -prerelease -products '*' -property installationPath
    $tools = foreach ($instance in $instances) {
        Get-ChildItem -LiteralPath (Join-Path $instance 'VC\Tools\MSVC') -Directory -ErrorAction SilentlyContinue |
            Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'bin\Hostx64\x64\link.exe') }
    }
    $latest = $tools | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
    if (!$latest) { return }
    $lib = Join-Path $latest.FullName 'lib'
    if (Test-Path -LiteralPath (Join-Path $lib 'x64\msvcrt.lib')) { return }
    $crt = Join-Path $lib 'onecore\x64'
    if (-not (Test-Path -LiteralPath (Join-Path $crt 'msvcrt.lib'))) { return }

    $kits = Get-ItemPropertyValue 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots' -Name KitsRoot10
    $sdk = Get-ChildItem -LiteralPath (Join-Path $kits 'Lib') -Directory |
        Where-Object {
            (Test-Path -LiteralPath (Join-Path $_.FullName 'um\x64\kernel32.lib')) -and
            (Test-Path -LiteralPath (Join-Path $_.FullName 'ucrt\x64\ucrt.lib'))
        } | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
    if (!$sdk) { throw 'Install the Windows SDK with x64 libraries in Visual Studio Installer.' }
    $crt
    Join-Path $sdk.FullName 'um\x64'
    Join-Path $sdk.FullName 'ucrt\x64'
}

$originalLib = $env:LIB
Push-Location -LiteralPath $PSScriptRoot
try {
    $libraries = Get-AppraiserFallbackLibraries
    if ($libraries) {
        $env:LIB = (@($originalLib) + $libraries | Where-Object { $_ }) -join ';'
    }
    $commands = @('build')
    if ($Test) { $commands += 'test' }
    if ($Run) { $commands += 'run' }
    foreach ($command in $commands) {
        $extra = @()
        if ($command -eq 'test') { $extra = @('--all-targets') }
        if ($command -eq 'build' -and $Updater) { $extra = @('--bins','--example','update-data') }
        & cargo "+$toolchain" $command --release --locked @extra
        if ($LASTEXITCODE -ne 0) { throw "Cargo $command failed (exit code $LASTEXITCODE)." }
    }
}
finally {
    $env:LIB = $originalLib
    Pop-Location
}
