import "dotenv/config";
import { prisma } from "../config/prisma.js";
import { bindGymRazorpayAccount } from "../services/gateway-account.service.js";

async function main() {
    const [, , gymId, credentialRef] = process.argv;

    if (!gymId || !credentialRef) {
        console.error("Usage: node src/scripts/bind-razorpay-account.js <gymId> <credentialRef>");
        process.exitCode = 1;
        return;
    }

    const settings = await bindGymRazorpayAccount({ gymId, credentialRef });
    console.log(JSON.stringify({
        success: true,
        gymId: settings.gymId,
        provider: settings.provider,
        providerAccountId: settings.providerAccountId,
        providerVerified: settings.providerVerified,
        onlineEnabled: settings.onlineEnabled
    }, null, 2));
}

main()
    .catch(error => {
        console.error(error?.message || "Unable to bind Razorpay account.");
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
