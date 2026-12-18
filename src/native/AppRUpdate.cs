using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;

internal static class AppRUpdate
{
    private static void Verify(string path, string hash)
    {
        using (var stream = File.OpenRead(path))
        using (var sha = SHA256.Create())
        {
            var actual = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
            if (!String.Equals(actual, hash, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Update verification failed.");
        }
    }

    private static void InstallPortable(string download, string target, string hash)
    {
        // Stage on the same volume. The portable launcher can outlive Electron.
        string next = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
        string backup = next + ".bak";
        try
        {
            File.Copy(download, next);
            Verify(next, hash);
            for (int attempt = 0; ; attempt++)
            {
                try { File.Replace(next, target, backup); break; }
                catch (IOException) { if (attempt >= 60) throw; Thread.Sleep(500); }
            }
            try
            {
                var start = new ProcessStartInfo(target) {
                    WorkingDirectory = Path.GetDirectoryName(target), UseShellExecute = false
                };
                start.EnvironmentVariables.Remove("PORTABLE_EXECUTABLE_FILE");
                start.EnvironmentVariables.Remove("PORTABLE_EXECUTABLE_DIR");
                start.EnvironmentVariables.Remove("PORTABLE_EXECUTABLE_APP_FILENAME");
                using (Process.Start(start)) { }
            }
            catch
            {
                File.Replace(backup, target, null);
                throw;
            }
            File.Delete(backup);
        }
        finally { if (File.Exists(next)) File.Delete(next); }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 3 && args.Length != 4) return 1;
        try
        {
            Process parent = null;
            try { parent = Process.GetProcessById(Int32.Parse(args[0])); }
            catch (ArgumentException) { /* App already exited */ }
            using (parent)
            {
                if (parent != null && !parent.WaitForExit(60000))
                    throw new IOException("App-R is still running. Please retry from Settings.");
            }
            string file = args[1];
            Verify(file, args[2]);
            if (args.Length == 4) InstallPortable(file, args[3], args[2]);
            else
            {
                var start = new ProcessStartInfo(file, "/S --updated --force-run") { UseShellExecute = true };
                using (var installer = Process.Start(start))
                {
                    installer.WaitForExit();
                    if (installer.ExitCode != 0) throw new IOException("Setup returned " + installer.ExitCode);
                }
            }
            try { File.Delete(file); Directory.Delete(Path.GetDirectoryName(file)); }
            catch (IOException) { /* Windows may still hold the downloaded file. */ }
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show("App-R could not finish the update. " + error.Message, "My Printer App-R",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
